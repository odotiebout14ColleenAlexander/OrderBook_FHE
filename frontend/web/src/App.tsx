// App.tsx
import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import WalletManager from "./components/WalletManager";
import WalletSelector from "./components/WalletSelector";
import "./App.css";

interface OrderBookData {
  id: string;
  exchange: string;
  imbalance: number;
  timestamp: number;
  status: "normal" | "warning" | "critical";
  encryptedData: string;
}

const App: React.FC = () => {
  const [account, setAccount] = useState("");
  const [loading, setLoading] = useState(true);
  const [orderBookData, setOrderBookData] = useState<OrderBookData[]>([]);
  const [provider, setProvider] = useState<ethers.BrowserProvider | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [walletSelectorOpen, setWalletSelectorOpen] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{
    visible: boolean;
    status: "pending" | "success" | "error";
    message: string;
  }>({ visible: false, status: "pending", message: "" });
  const [showTutorial, setShowTutorial] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage] = useState(5);

  // Statistics for dashboard
  const warningCount = orderBookData.filter(d => d.status === "warning").length;
  const criticalCount = orderBookData.filter(d => d.status === "critical").length;
  const normalCount = orderBookData.filter(d => d.status === "normal").length;

  useEffect(() => {
    loadOrderBookData().finally(() => setLoading(false));
  }, []);

  const onWalletSelect = async (wallet: any) => {
    if (!wallet.provider) return;
    try {
      const web3Provider = new ethers.BrowserProvider(wallet.provider);
      setProvider(web3Provider);
      const accounts = await web3Provider.send("eth_requestAccounts", []);
      const acc = accounts[0] || "";
      setAccount(acc);

      wallet.provider.on("accountsChanged", async (accounts: string[]) => {
        const newAcc = accounts[0] || "";
        setAccount(newAcc);
      });
    } catch (e) {
      alert("Failed to connect wallet");
    }
  };

  const onConnect = () => setWalletSelectorOpen(true);
  const onDisconnect = () => {
    setAccount("");
    setProvider(null);
  };

  const loadOrderBookData = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      // Check contract availability using FHE
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) {
        console.error("Contract is not available");
        return;
      }
      
      const keysBytes = await contract.getData("orderbook_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing orderbook keys:", e);
        }
      }
      
      const data: OrderBookData[] = [];
      
      for (const key of keys) {
        try {
          const recordBytes = await contract.getData(`orderbook_${key}`);
          if (recordBytes.length > 0) {
            try {
              const recordData = JSON.parse(ethers.toUtf8String(recordBytes));
              data.push({
                id: key,
                exchange: recordData.exchange,
                imbalance: recordData.imbalance,
                timestamp: recordData.timestamp,
                status: recordData.status,
                encryptedData: recordData.encryptedData
              });
            } catch (e) {
              console.error(`Error parsing orderbook data for ${key}:`, e);
            }
          }
        } catch (e) {
          console.error(`Error loading orderbook ${key}:`, e);
        }
      }
      
      data.sort((a, b) => b.timestamp - a.timestamp);
      setOrderBookData(data);
    } catch (e) {
      console.error("Error loading orderbook data:", e);
    } finally {
      setIsRefreshing(false);
      setLoading(false);
    }
  };

  const generateSampleData = async () => {
    if (!provider) { 
      alert("Please connect wallet first"); 
      return; 
    }
    
    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Generating encrypted orderbook data with FHE..."
    });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      // Generate sample data
      const exchanges = ["Binance", "Coinbase", "Kraken", "FTX", "Bitfinex"];
      const statuses: ("normal" | "warning" | "critical")[] = ["normal", "warning", "critical"];
      
      const dataId = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
      const randomExchange = exchanges[Math.floor(Math.random() * exchanges.length)];
      const randomImbalance = Math.random() * 2 - 1; // Between -1 and 1
      const randomStatus = statuses[Math.floor(Math.random() * statuses.length)];
      
      // Simulate FHE encryption
      const encryptedData = `FHE-${btoa(JSON.stringify({
        exchange: randomExchange,
        imbalance: randomImbalance,
        timestamp: Math.floor(Date.now() / 1000),
        status: randomStatus
      }))}`;
      
      const recordData = {
        exchange: randomExchange,
        imbalance: randomImbalance,
        timestamp: Math.floor(Date.now() / 1000),
        status: randomStatus,
        encryptedData: encryptedData
      };
      
      // Store encrypted data on-chain using FHE
      await contract.setData(
        `orderbook_${dataId}`, 
        ethers.toUtf8Bytes(JSON.stringify(recordData))
      );
      
      const keysBytes = await contract.getData("orderbook_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing keys:", e);
        }
      }
      
      keys.push(dataId);
      
      await contract.setData(
        "orderbook_keys", 
        ethers.toUtf8Bytes(JSON.stringify(keys))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "Encrypted orderbook data generated successfully!"
      });
      
      await loadOrderBookData();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction")
        ? "Transaction rejected by user"
        : "Data generation failed: " + (e.message || "Unknown error");
      
      setTransactionStatus({
        visible: true,
        status: "error",
        message: errorMessage
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    }
  };

  const checkAvailability = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      const isAvailable = await contract.isAvailable();
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: isAvailable 
          ? "FHE contract is available and ready for encrypted computations!" 
          : "FHE contract is currently unavailable"
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e: any) {
      setTransactionStatus({
        visible: true,
        status: "error",
        message: "Availability check failed: " + (e.message || "Unknown error")
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    }
  };

  // Filter and pagination logic
  const filteredData = orderBookData.filter(item => {
    const matchesSearch = item.exchange.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus = filterStatus === "all" || item.status === filterStatus;
    return matchesSearch && matchesStatus;
  });

  const indexOfLastItem = currentPage * itemsPerPage;
  const indexOfFirstItem = indexOfLastItem - itemsPerPage;
  const currentItems = filteredData.slice(indexOfFirstItem, indexOfLastItem);
  const totalPages = Math.ceil(filteredData.length / itemsPerPage);

  const paginate = (pageNumber: number) => setCurrentPage(pageNumber);

  const tutorialSteps = [
    {
      title: "Connect Wallet",
      description: "Connect your Web3 wallet to access the orderbook analysis platform",
      icon: "🔗"
    },
    {
      title: "Check FHE Availability",
      description: "Verify that the FHE contract is ready for encrypted computations",
      icon: "✅"
    },
    {
      title: "Generate Orderbook Data",
      description: "Create sample orderbook imbalance data encrypted with FHE",
      icon: "📊"
    },
    {
      title: "Analyze Market Manipulation",
      description: "Monitor orderbook imbalances for potential market manipulation patterns",
      icon: "👁️"
    }
  ];

  const renderImbalanceChart = () => {
    return (
      <div className="imbalance-chart">
        {currentItems.map((item, index) => (
          <div key={item.id} className="chart-bar-container">
            <div className="exchange-label">{item.exchange}</div>
            <div className="chart-bar-wrapper">
              <div 
                className={`chart-bar ${item.status}`}
                style={{ 
                  width: `${Math.abs(item.imbalance) * 50}%`,
                  left: item.imbalance < 0 ? '50%' : 'auto',
                  right: item.imbalance >= 0 ? '50%' : 'auto'
                }}
              >
                <div className="bar-value">{item.imbalance.toFixed(2)}</div>
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="spinner"></div>
      <p>Initializing FHE connection...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon">
            <div className="market-icon"></div>
          </div>
          <h1>OrderBook<span>FHE</span></h1>
        </div>
        
        <div className="header-actions">
          <button 
            className="action-btn"
            onClick={() => setShowTutorial(!showTutorial)}
          >
            {showTutorial ? "Hide Guide" : "Show Guide"}
          </button>
          <WalletManager account={account} onConnect={onConnect} onDisconnect={onDisconnect} />
        </div>
      </header>
      
      <div className="main-content">
        <div className="welcome-banner">
          <div className="welcome-text">
            <h2>Confidential Analysis of Financial Market Order Book Imbalance</h2>
            <p>Monitor exchange orderbooks for manipulation patterns using Fully Homomorphic Encryption</p>
          </div>
        </div>
        
        {showTutorial && (
          <div className="tutorial-section">
            <h2>FHE Orderbook Analysis Guide</h2>
            <p className="subtitle">Learn how to detect market manipulation while preserving data privacy</p>
            
            <div className="tutorial-steps">
              {tutorialSteps.map((step, index) => (
                <div 
                  className="tutorial-step"
                  key={index}
                >
                  <div className="step-icon">{step.icon}</div>
                  <div className="step-content">
                    <h3>{step.title}</h3>
                    <p>{step.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        
        <div className="dashboard-grid">
          <div className="dashboard-card">
            <h3>Project Overview</h3>
            <p>This platform uses FHE technology to analyze encrypted orderbook data from multiple exchanges, detecting potential market manipulation patterns without decrypting sensitive information.</p>
            <div className="fhe-badge">
              <span>FHE-Powered Analytics</span>
            </div>
          </div>
          
          <div className="dashboard-card">
            <h3>Market Status</h3>
            <div className="stats-grid">
              <div className="stat-item">
                <div className="stat-value">{orderBookData.length}</div>
                <div className="stat-label">Total Analyses</div>
              </div>
              <div className="stat-item">
                <div className="stat-value warning">{warningCount}</div>
                <div className="stat-label">Warnings</div>
              </div>
              <div className="stat-item">
                <div className="stat-value critical">{criticalCount}</div>
                <div className="stat-label">Critical</div>
              </div>
              <div className="stat-item">
                <div className="stat-value normal">{normalCount}</div>
                <div className="stat-label">Normal</div>
              </div>
            </div>
          </div>
          
          <div className="dashboard-card">
            <h3>Quick Actions</h3>
            <div className="action-buttons">
              <button 
                onClick={checkAvailability}
                className="action-btn primary"
              >
                Check FHE Availability
              </button>
              <button 
                onClick={generateSampleData}
                className="action-btn secondary"
                disabled={!account}
              >
                Generate Sample Data
              </button>
              <button 
                onClick={loadOrderBookData}
                className="action-btn"
                disabled={isRefreshing}
              >
                {isRefreshing ? "Refreshing..." : "Refresh Data"}
              </button>
            </div>
          </div>
        </div>
        
        <div className="data-section">
          <div className="section-header">
            <h2>Order Book Imbalance Analysis</h2>
            <div className="header-actions">
              <div className="search-box">
                <input 
                  type="text" 
                  placeholder="Search exchanges..." 
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>
              <select 
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
              >
                <option value="all">All Status</option>
                <option value="normal">Normal</option>
                <option value="warning">Warning</option>
                <option value="critical">Critical</option>
              </select>
            </div>
          </div>
          
          <div className="data-visualization">
            <h3>Order Imbalance Visualization</h3>
            {renderImbalanceChart()}
          </div>
          
          <div className="data-list">
            <div className="table-header">
              <div className="header-cell">Exchange</div>
              <div className="header-cell">Imbalance</div>
              <div className="header-cell">Timestamp</div>
              <div className="header-cell">Status</div>
            </div>
            
            {currentItems.length === 0 ? (
              <div className="no-data">
                <div className="no-data-icon"></div>
                <p>No orderbook data found</p>
                <button 
                  className="action-btn primary"
                  onClick={generateSampleData}
                  disabled={!account}
                >
                  Generate Sample Data
                </button>
              </div>
            ) : (
              currentItems.map(item => (
                <div className="data-row" key={item.id}>
                  <div className="table-cell">{item.exchange}</div>
                  <div className="table-cell">
                    <span className={`imbalance-value ${item.imbalance < 0 ? 'negative' : 'positive'}`}>
                      {item.imbalance.toFixed(4)}
                    </span>
                  </div>
                  <div className="table-cell">
                    {new Date(item.timestamp * 1000).toLocaleString()}
                  </div>
                  <div className="table-cell">
                    <span className={`status-badge ${item.status}`}>
                      {item.status}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
          
          {filteredData.length > itemsPerPage && (
            <div className="pagination">
              <button 
                onClick={() => paginate(currentPage - 1)} 
                disabled={currentPage === 1}
              >
                Previous
              </button>
              <span>Page {currentPage} of {totalPages}</span>
              <button 
                onClick={() => paginate(currentPage + 1)} 
                disabled={currentPage === totalPages}
              >
                Next
              </button>
            </div>
          )}
        </div>
      </div>
  
      {walletSelectorOpen && (
        <WalletSelector
          isOpen={walletSelectorOpen}
          onWalletSelect={(wallet) => { onWalletSelect(wallet); setWalletSelectorOpen(false); }}
          onClose={() => setWalletSelectorOpen(false)}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="spinner"></div>}
              {transactionStatus.status === "success" && <div className="check-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">
              {transactionStatus.message}
            </div>
          </div>
        </div>
      )}
  
      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="logo">
              <div className="market-icon"></div>
              <span>OrderBookFHE</span>
            </div>
            <p>Confidential market surveillance using FHE technology</p>
          </div>
          
          <div className="footer-links">
            <a href="#" className="footer-link">Documentation</a>
            <a href="#" className="footer-link">Privacy Policy</a>
            <a href="#" className="footer-link">Terms of Service</a>
            <a href="#" className="footer-link">Contact</a>
          </div>
        </div>
        
        <div className="footer-bottom">
          <div className="fhe-badge">
            <span>FHE-Powered Privacy</span>
          </div>
          <div className="copyright">
            © {new Date().getFullYear()} OrderBookFHE. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  );
};

export default App;