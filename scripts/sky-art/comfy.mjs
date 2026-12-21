// Paints a picture with FLUX.3 Image Klein in a local ComfyUI, from a prompt alone or by editing a
// reference picture (docs/plan-sky-islands.md, Making the art). Everything goes through ComfyUI's
// web API (upload, queue, history, view), so it needs only the address, COMFY_URL, which defaults
// to ComfyUI's own http://127.0.0.1:8188.
//
// The graphs are ComfyUI's own FLUX 3 Image Klein (distilled) templates: image edit (the
// reference scaled to the painting's size and given as a reference latent, a zeroed negative,
// euler) and text to image (an empty negative, an empty latent, er_sde), both at 16 steps and
// cfg 1, which the distilled model is tuned for. The decode is tiled so a large painting fits in
// 8 GB of graphics memory.

export const COMFY = process.env.COMFY_URL ?? 'http://127.0.0.1:8188';

const MODELS = {
    unet: 'flux3-image-klein-int8-convrot.safetensors',
    clip: 'qwen3vl_4b_int8_convrot.safetensors',
    vae: 'flux2-vae.safetensors',
};

const call = async (route, init) => {
    let res;
    try {
        res = await fetch(`${COMFY}${route}`, init);
    } catch (error) {
        throw new Error(`ComfyUI is not answering at ${COMFY} (${error.cause?.code ?? error.message}). Start it, or set COMFY_URL.`);
    }
    if (!res.ok) throw new Error(`ComfyUI ${route} answered ${res.status}: ${(await res.text()).slice(0, 600)}`);
    return res;
};

/** Uploads a PNG into ComfyUI's input folder and returns the name a LoadImage node takes. */
const upload = async (png, name) => {
    const form = new FormData();
    form.append('image', new Blob([png], { type: 'image/png' }), name);
    form.append('overwrite', 'true');
    const body = await (await call('/upload/image', { method: 'POST', body: form })).json();
    return body.subfolder ? `${body.subfolder}/${body.name}` : body.name;
};

const graph = ({ prompt, input, width, height, seed, steps }) => {
    const g = {
        unet: { class_type: 'UNETLoader', inputs: { unet_name: MODELS.unet, weight_dtype: 'default' } },
        clip: { class_type: 'CLIPLoader', inputs: { clip_name: MODELS.clip, type: 'flux3', device: 'default' } },
        vae: { class_type: 'VAELoader', inputs: { vae_name: MODELS.vae } },
        pos: { class_type: 'CLIPTextEncode', inputs: { clip: ['clip', 0], text: prompt } },
        sample: {
            class_type: 'KSampler',
            inputs: { model: ['unet', 0], seed, steps, cfg: 1, sampler_name: 'euler', scheduler: 'simple', denoise: 1 },
        },
        decoded: {
            class_type: 'VAEDecodeTiled',
            inputs: { samples: ['sample', 0], vae: ['vae', 0], tile_size: 512, overlap: 64, temporal_size: 64, temporal_overlap: 8 },
        },
        save: { class_type: 'SaveImage', inputs: { images: ['decoded', 0], filename_prefix: 'sky-art' } },
    };
    if (input) {
        g.ref = { class_type: 'LoadImage', inputs: { image: input } };
        g.scaled = { class_type: 'ImageScale', inputs: { image: ['ref', 0], upscale_method: 'lanczos', width, height, crop: 'center' } };
        g.neg = { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['pos', 0] } };
        g.refs = {
            class_type: 'ReferenceMultiLatent',
            inputs: { positive: ['pos', 0], negative: ['neg', 0], vae: ['vae', 0], resolution: 'keep resolution', 'images.image0': ['scaled', 0] },
        };
        Object.assign(g.sample.inputs, { positive: ['refs', 0], negative: ['refs', 1], latent_image: ['refs', 2] });
    } else {
        g.neg = { class_type: 'CLIPTextEncode', inputs: { clip: ['clip', 0], text: '' } };
        g.empty = { class_type: 'EmptyFlux2LatentImage', inputs: { width, height, batch_size: 1 } };
        Object.assign(g.sample.inputs, { positive: ['pos', 0], negative: ['neg', 0], latent_image: ['empty', 0], sampler_name: 'er_sde' });
    }
    return g;
};

/**
 * Paints one picture and returns it as PNG bytes. `reference` (PNG bytes) makes it an edit of that
 * picture; without one it paints from the prompt alone. Both sides must be multiples of 16.
 */
export async function paint({ prompt, reference = null, width, height, seed, steps = 16, name = 'sky-art' }) {
    if (width % 16 || height % 16) throw new Error(`both sides must be multiples of 16, not ${width} by ${height}`);
    const input = reference ? await upload(reference, `${name}.png`) : null;
    const queued = await (
        await call('/prompt', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ prompt: graph({ prompt, input, width, height, seed, steps }) }),
        })
    ).json();
    if (!queued.prompt_id) throw new Error(`ComfyUI refused the job: ${JSON.stringify(queued.error ?? queued.node_errors ?? queued)}`);
    for (;;) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        const job = (await (await call(`/history/${queued.prompt_id}`)).json())[queued.prompt_id];
        if (!job) continue;
        if (job.status?.status_str === 'error') throw new Error(`the job failed: ${JSON.stringify(job.status.messages).slice(0, 1200)}`);
        const image = Object.values(job.outputs ?? {}).flatMap((o) => o.images ?? [])[0];
        if (!image) continue;
        const query = new URLSearchParams({ filename: image.filename, subfolder: image.subfolder ?? '', type: image.type ?? 'output' });
        return Buffer.from(await (await call(`/view?${query}`)).arrayBuffer());
    }
}
