// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Anchors water meter readings on-chain via events.
/// Floats are encoded as integers (×1000) to avoid Solidity limitations.
contract MeterRegistry {
    event ReadingRecorded(
        uint256         dbId,
        string  indexed device,
        uint32          pulsesPerSec,
        uint32          flowRateMilli,       // flow_rate * 1000
        uint32          totalLitersMilli,    // total_consumption_l * 1000
        uint32          totalMl,
        uint256         timestamp
    );

    function record(
        uint256 dbId,
        string calldata device,
        uint32 pulsesPerSec,
        uint32 flowRateMilli,
        uint32 totalLitersMilli,
        uint32 totalMl
    ) external {
        emit ReadingRecorded(
            dbId,
            device,
            pulsesPerSec,
            flowRateMilli,
            totalLitersMilli,
            totalMl,
            block.timestamp
        );
    }
}
