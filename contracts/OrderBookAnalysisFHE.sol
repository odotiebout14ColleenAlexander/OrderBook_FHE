// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract OrderBookAnalysisFHE is SepoliaConfig {
    struct EncryptedOrderBook {
        uint256 bookId;
        euint32 encryptedBidVolume;    // Encrypted bid order volume
        euint32 encryptedAskVolume;    // Encrypted ask order volume
        euint32 encryptedBidPrice;     // Encrypted bid price level
        euint32 encryptedAskPrice;     // Encrypted ask price level
        uint256 timestamp;
    }
    
    struct EncryptedAnalysisParams {
        uint256 paramId;
        euint32 encryptedThreshold;    // Encrypted imbalance threshold
        euint32 encryptedTimeWindow;   // Encrypted analysis time window
    }
    
    struct DecryptedAlert {
        uint32 imbalanceScore;
        uint32 manipulationRisk;
        bool isRevealed;
    }

    uint256 public orderBookCount;
    uint256 public paramSetCount;
    mapping(uint256 => EncryptedOrderBook) public orderBooks;
    mapping(uint256 => EncryptedAnalysisParams) public analysisParams;
    mapping(uint256 => DecryptedAlert) public manipulationAlerts;
    
    mapping(uint256 => euint32) private encryptedExchangeStats;
    uint256[] private exchangeList;
    
    mapping(uint256 => uint256) private requestToBookId;
    
    event OrderBookSubmitted(uint256 indexed bookId, uint256 timestamp);
    event AnalysisRequested(uint256 indexed bookId);
    event ManipulationAlert(uint256 indexed bookId, uint32 riskLevel);
    
    modifier onlyRegulator() {
        // Add regulator authorization logic
        _;
    }
    
    modifier onlyExchange() {
        // Add exchange authorization logic
        _;
    }
    
    function submitOrderBookData(
        euint32 encryptedBidVolume,
        euint32 encryptedAskVolume,
        euint32 encryptedBidPrice,
        euint32 encryptedAskPrice
    ) public onlyExchange {
        orderBookCount += 1;
        uint256 newId = orderBookCount;
        
        orderBooks[newId] = EncryptedOrderBook({
            bookId: newId,
            encryptedBidVolume: encryptedBidVolume,
            encryptedAskVolume: encryptedAskVolume,
            encryptedBidPrice: encryptedBidPrice,
            encryptedAskPrice: encryptedAskPrice,
            timestamp: block.timestamp
        });
        
        emit OrderBookSubmitted(newId, block.timestamp);
    }
    
    function setAnalysisParameters(
        euint32 encryptedThreshold,
        euint32 encryptedTimeWindow
    ) public onlyRegulator {
        paramSetCount += 1;
        uint256 newId = paramSetCount;
        
        analysisParams[newId] = EncryptedAnalysisParams({
            paramId: newId,
            encryptedThreshold: encryptedThreshold,
            encryptedTimeWindow: encryptedTimeWindow
        });
    }
    
    function requestImbalanceAnalysis(uint256 bookId, uint256 paramId) public onlyRegulator {
        EncryptedOrderBook storage book = orderBooks[bookId];
        EncryptedAnalysisParams storage params = analysisParams[paramId];
        
        bytes32[] memory ciphertexts = new bytes32[](6);
        ciphertexts[0] = FHE.toBytes32(book.encryptedBidVolume);
        ciphertexts[1] = FHE.toBytes32(book.encryptedAskVolume);
        ciphertexts[2] = FHE.toBytes32(book.encryptedBidPrice);
        ciphertexts[3] = FHE.toBytes32(book.encryptedAskPrice);
        ciphertexts[4] = FHE.toBytes32(params.encryptedThreshold);
        ciphertexts[5] = FHE.toBytes32(params.encryptedTimeWindow);
        
        uint256 reqId = FHE.requestDecryption(ciphertexts, this.analyzeOrderBook.selector);
        requestToBookId[reqId] = bookId;
        
        emit AnalysisRequested(bookId);
    }
    
    function analyzeOrderBook(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        uint256 bookId = requestToBookId[requestId];
        require(bookId != 0, "Invalid request");
        
        FHE.checkSignatures(requestId, cleartexts, proof);
        
        uint32[] memory results = abi.decode(cleartexts, (uint32[]));
        
        uint32 bidVolume = results[0];
        uint32 askVolume = results[1];
        uint32 bidPrice = results[2];
        uint32 askPrice = results[3];
        uint32 threshold = results[4];
        uint32 timeWindow = results[5];
        
        // Simplified imbalance calculation
        uint32 imbalanceScore = (bidVolume > askVolume) ? 
            (bidVolume - askVolume) * 100 / (bidVolume + 1) : 
            (askVolume - bidVolume) * 100 / (askVolume + 1);
            
        // Simplified manipulation risk assessment
        uint32 riskLevel = 0;
        if (imbalanceScore > threshold) {
            riskLevel = imbalanceScore * timeWindow / 100;
        }
        
        manipulationAlerts[bookId] = DecryptedAlert({
            imbalanceScore: imbalanceScore,
            manipulationRisk: riskLevel,
            isRevealed: true
        });
        
        emit ManipulationAlert(bookId, riskLevel);
    }
    
    function getManipulationAlert(uint256 bookId) public view returns (
        uint32 imbalanceScore,
        uint32 manipulationRisk,
        bool isRevealed
    ) {
        DecryptedAlert storage alert = manipulationAlerts[bookId];
        return (alert.imbalanceScore, alert.manipulationRisk, alert.isRevealed);
    }
    
    function calculateMarketWideImbalance(euint32[] memory bidVolumes, euint32[] memory askVolumes) 
        public pure returns (euint32) 
    {
        require(bidVolumes.length == askVolumes.length, "Array length mismatch");
        
        euint32 totalBids = FHE.asEuint32(0);
        euint32 totalAsks = FHE.asEuint32(0);
        
        for (uint i = 0; i < bidVolumes.length; i++) {
            totalBids = FHE.add(totalBids, bidVolumes[i]);
            totalAsks = FHE.add(totalAsks, askVolumes[i]);
        }
        
        euint32 imbalance = FHE.sub(totalBids, totalAsks);
        return FHE.div(imbalance, FHE.asEuint32(uint32(bidVolumes.length)));
    }
    
    function requestExchangeStats(uint256 exchangeId) public onlyRegulator {
        euint32 stats = encryptedExchangeStats[exchangeId];
        require(FHE.isInitialized(stats), "Exchange not found");
        
        bytes32[] memory ciphertexts = new bytes32[](1);
        ciphertexts[0] = FHE.toBytes32(stats);
        
        uint256 reqId = FHE.requestDecryption(ciphertexts, this.decryptExchangeStats.selector);
        requestToBookId[reqId] = exchangeId;
    }
    
    function decryptExchangeStats(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        uint256 exchangeId = requestToBookId[requestId];
        
        FHE.checkSignatures(requestId, cleartexts, proof);
        
        uint32 stats = abi.decode(cleartexts, (uint32));
        // Handle decrypted exchange statistics
    }
    
    function bytes32ToUint(bytes32 b) private pure returns (uint256) {
        return uint256(b);
    }
}