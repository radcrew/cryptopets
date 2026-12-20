import React from 'react';
import { useAuth } from '@shared/core';
import NeonButton, { type NeonButtonProps } from '@components/ui/neon-button';

type Props = NeonButtonProps & {
    /** What the key says while signed out: "Sign in to play" on a game screen, plain "Sign in" on a gate. */
    signInLabel?: string;
};

/**
 * Primary action button that gates on auth: when signed out it becomes a sign-in key driving
 * the wallet sign-in flow; when signed in it renders the given action. Styled via the shared
 * <NeonButton> (tone/size props).
 */
const AuthActionButton: React.FC<Props> = ({ onClick, disabled, children, signInLabel = 'Sign in to play', ...rest }) => {
    const { isAuthenticated, signAndLogin, isSigning, isVerifying, isNonceLoading } = useAuth();

    if (!isAuthenticated) {
        const isSigningIn = isNonceLoading || isSigning || isVerifying;
        const signingLabel = isNonceLoading
            ? 'Preparing…'
            : isSigning
            ? 'Check your wallet…'
            : 'Verifying…';
        return (
            <NeonButton onClick={() => signAndLogin()} disabled={isSigningIn} {...rest}>
                {isSigningIn ? signingLabel : signInLabel}
            </NeonButton>
        );
    }

    return (
        <NeonButton onClick={onClick} disabled={disabled} {...rest}>
            {children}
        </NeonButton>
    );
};

export default AuthActionButton;
