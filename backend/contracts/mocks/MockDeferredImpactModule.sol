// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {IDeferredImpactModule} from "../interfaces/IDeferredImpactModule.sol";

/**
 * @title MockDeferredImpactModule
 * @notice Test fixture proving any future anti-farming deferred impact domain (e.g. MEDIATION, CURATION)
 *         can be plugged into ActionValidator + ResilienceIndex with zero core redeployment.
 */
contract MockDeferredImpactModule is IDeferredImpactModule {
    struct TargetItem {
        address beneficiary;
        uint256 baseSignal;
        uint16 multiplierBps;
        uint16 usageCount;
    }

    mapping(bytes32 => TargetItem) public items;

    function anchorItem(bytes32 targetId, address beneficiary, uint256 baseSignal, uint16 multiplierBps) external {
        items[targetId] = TargetItem({
            beneficiary: beneficiary,
            baseSignal: baseSignal,
            multiplierBps: multiplierBps,
            usageCount: 0
        });
    }

    function recordVerifiedUsage(
        bytes32 targetId,
        address /* actor */,
        uint256 /* serviceId */,
        bytes32 /* proofRef */
    ) external override returns (address beneficiary, uint256 baseSignal, uint16 multiplierBps, uint16 subScoreBps) {
        TargetItem storage item = items[targetId];
        item.usageCount += 1;
        beneficiary = item.beneficiary;
        baseSignal = item.baseSignal;
        multiplierBps = item.multiplierBps;
        subScoreBps = uint16(item.usageCount * 1_000);
    }
}
