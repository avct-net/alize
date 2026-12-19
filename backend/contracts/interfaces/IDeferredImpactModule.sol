// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

/**
 * @title IDeferredImpactModule
 * @author Alize Chain
 * @notice Standard plug-and-play interface for isolated, anti-farming deferred impact modules.
 * @dev Creating/anchoring content stores a latent quality signal (0 global IRC/ICE credit).
 *      Global impact is unlocked ONLY when ActionValidator forwards a verified usage proof
 *      (QR scan, share, attendance, peer validation, etc.) via `recordVerifiedUsage`.
 */
interface IDeferredImpactModule {
    /**
     * @notice Records a verified usage trigger and returns the modulated global impact parameters.
     * @param targetId Unique identifier of the anchored item (newsId, mediationId, exhibitionId, ...).
     * @param actor Verified member performing the usage action.
     * @param serviceId ActionValidator serviceId distinguishing trigger types (e.g. scan vs share).
     * @param proofRef Unique anti-replay proof reference (e.g. bytes32(request.nonce)).
     * @return beneficiary Structure or member credited with the modulated global IRC/ICE impact.
     * @return baseSignal Unmodulated base signal units for this trigger (0 skips global impact credit).
     * @return multiplierBps Latent quality multiplier in BPS (e.g. 10_000 = 1.00x .. 12_500 = 1.25x; 0 = revoked).
     * @return subScoreBps Updated item-level sub-index in BPS (0..10_000).
     */
    function recordVerifiedUsage(
        bytes32 targetId,
        address actor,
        uint256 serviceId,
        bytes32 proofRef
    ) external returns (address beneficiary, uint256 baseSignal, uint16 multiplierBps, uint16 subScoreBps);
}
