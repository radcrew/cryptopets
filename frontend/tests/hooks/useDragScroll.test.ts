// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { attachDragScroll } from '@hooks/useDragScroll';

/** A pointer event as a mouse (or a finger) would send it, at a point along the list. */
const fire = (el: Element, type: string, x: number, pointerType = 'mouse') => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 0, button: 0 });
    Object.defineProperty(event, 'pointerType', { value: pointerType });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    el.dispatchEvent(event);
};

const setUp = () => {
    const list = document.createElement('div');
    const pet = document.createElement('button');
    list.append(pet);
    document.body.append(list);
    const chosen = vi.fn();
    pet.addEventListener('click', chosen);
    const detach = attachDragScroll(list);
    return { list, pet, chosen, detach };
};

afterEach(() => {
    document.body.innerHTML = '';
});

describe('attachDragScroll', () => {
    it('never lets a drag across a pet also choose it', () => {
        const { list, pet, chosen, detach } = setUp();
        expect(list.dataset.dragScroll).toBe('');

        fire(pet, 'pointerdown', 100);
        fire(pet, 'pointermove', 60);
        expect(list.dataset.dragging).toBe('true');
        fire(pet, 'pointerup', 60);
        pet.click();
        expect(chosen).not.toHaveBeenCalled();
        detach();
    });

    it('keeps a press that barely moves a click', () => {
        const { pet, chosen, detach } = setUp();
        fire(pet, 'pointerdown', 100);
        fire(pet, 'pointermove', 103);
        fire(pet, 'pointerup', 103);
        pet.click();
        expect(chosen).toHaveBeenCalledTimes(1);
        detach();
    });

    it('leaves a finger to the browser, which scrolls on its own', () => {
        const { list, pet, detach } = setUp();
        fire(pet, 'pointerdown', 100, 'touch');
        fire(pet, 'pointermove', 40, 'touch');
        expect(list.dataset.dragging).toBeUndefined();
        detach();
        expect(list.dataset.dragScroll).toBeUndefined();
    });
});
