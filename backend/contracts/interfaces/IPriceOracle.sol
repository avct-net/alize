// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

/**
 * @title IPriceOracle
 * @author Alize Chain
 * @notice Chainlink-compatible external price oracle interface returning ALZE/EUR exchange rate data.
 * @dev Answer represents the EUR price of 1 ALZE scaled by `decimals()`.
 */
interface IPriceOracle {
    /**
     * @notice Returns the number of decimals of the oracle answer.
     * @return Decimal precision of the price feed.
     */
    function decimals() external view returns (uint8);

    /**
     * @notice Returns the latest round price data from the external oracle.
     * @return roundId Round identifier.
     * @return answer Price of 1 ALZE in EUR scaled by `decimals()`.
     * @return startedAt Timestamp when the round started.
     * @return updatedAt Timestamp when the round was last updated.
     * @return answeredInRound Round ID in which the answer was computed.
     */
    function latestRoundData()
        external
        view
        returns (
            uint80 roundId,
            int256 answer,
            uint256 startedAt,
            uint256 updatedAt,
            uint80 answeredInRound
        );
}
