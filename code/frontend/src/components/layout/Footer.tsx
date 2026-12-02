import React from 'react';

export const Footer: React.FC = () => {
  return (
    <footer className="app-footer">
      <div className="footer-container">
        <div className="footer-brand">
          <span>UberLite Distributed Mobility Engine</span>
        </div>
        <div className="footer-meta">
          <span className="status-indicator">
            <span className="status-dot"></span> Backend online
          </span>
          <span className="footer-divider">•</span>
          <span>UCS503P</span>
        </div>
      </div>
    </footer>
  );
};
