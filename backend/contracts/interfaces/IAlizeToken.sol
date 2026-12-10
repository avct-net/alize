// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol";

/**
 * @title IAlizeToken
 * @author Alize Chain
 * @notice Interface for the bounded-supply ALZE governance and utility token.
 * @dev Extends IERC20 and IERC20Permit and exposes timestamp-based voting clock metadata for Phase 2 governance.
 */
interface IAlizeToken is IERC20, IERC20Permit {
    /**
     * @notice Returns the current voting clock timestamp.
     * @return Current block timestamp as a uint48.
     */
    function clock() external view returns (uint48);

    /**
     * @notice Returns the ERC-6372 clock mode descriptor (`mode=timestamp`).
     * @return Clock mode string.
     */
    // solhint-disable-next-line func-name-mixedcase
    function CLOCK_MODE() external view returns (string memory);
}
