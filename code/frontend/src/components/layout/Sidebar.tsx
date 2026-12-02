import React from 'react';
import { useRouter } from '../../context/RouterContext';
import { useAuth } from '../../context/AuthContext';
import {
  MapPinIcon,
  ActivityIcon,
  HistoryIcon,
  TagIcon,
  SlidersIcon,
  CarIcon,
  StarIcon,
} from '../common/Icons';

interface SidebarProps {
  area: 'passenger' | 'driver';
}

export const Sidebar: React.FC<SidebarProps> = ({ area }) => {
  const { activeTab, setActiveTab } = useRouter();
  const { driver } = useAuth();

  if (area === 'passenger') {
    return (
      <aside className="sidebar">
        <div className="sidebar-header">
          <span className="sidebar-title">Passenger Portal</span>
        </div>
        <nav className="sidebar-nav">
          <button
            className={`sidebar-link ${activeTab === 'book' ? 'active' : ''}`}
            onClick={() => setActiveTab('book')}
          >
            <span className="sidebar-icon"><MapPinIcon size={16} /></span>
            <span>Book a ride</span>
          </button>
          <button
            className={`sidebar-link ${activeTab === 'active' ? 'active' : ''}`}
            onClick={() => setActiveTab('active')}
          >
            <span className="sidebar-icon"><ActivityIcon size={16} /></span>
            <span>Active ride</span>
          </button>
          <button
            className={`sidebar-link ${activeTab === 'history' ? 'active' : ''}`}
            onClick={() => setActiveTab('history')}
          >
            <span className="sidebar-icon"><HistoryIcon size={16} /></span>
            <span>Ride history</span>
          </button>
          <button
            className={`sidebar-link ${activeTab === 'fare' ? 'active' : ''}`}
            onClick={() => setActiveTab('fare')}
          >
            <span className="sidebar-icon"><TagIcon size={16} /></span>
            <span>Fare rates</span>
          </button>
        </nav>

        <div className="sidebar-widget">
          <div className="widget-card">
            <h4>Quick Preset</h4>
            <p className="text-muted text-xs">
              Delhi CP → Cyber City Gurugram (20 km) corridor pre-configured for verification.
            </p>
          </div>
        </div>
      </aside>
    );
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <span className="sidebar-title">Driver Console</span>
      </div>
      <nav className="sidebar-nav">
        <button
          className={`sidebar-link ${activeTab === 'status' ? 'active' : ''}`}
          onClick={() => setActiveTab('status')}
        >
          <span className="sidebar-icon"><SlidersIcon size={16} /></span>
          <span>Status & GPS</span>
        </button>
        <button
          className={`sidebar-link ${activeTab === 'active' ? 'active' : ''}`}
          onClick={() => setActiveTab('active')}
        >
          <span className="sidebar-icon"><CarIcon size={16} /></span>
          <span>Active trip</span>
        </button>
        <button
          className={`sidebar-link ${activeTab === 'history' ? 'active' : ''}`}
          onClick={() => setActiveTab('history')}
        >
          <span className="sidebar-icon"><HistoryIcon size={16} /></span>
          <span>Trip history</span>
        </button>
        <button
          className={`sidebar-link ${activeTab === 'feedbacks' ? 'active' : ''}`}
          onClick={() => setActiveTab('feedbacks')}
        >
          <span className="sidebar-icon"><StarIcon size={16} /></span>
          <span>Passenger reviews</span>
        </button>
      </nav>

      {driver && (
        <div className="sidebar-widget">
          <div className="widget-card driver-mini-card">
            <h4>Vehicle Info</h4>
            <div className="text-xs text-secondary">{driver.vehicleModel || 'Standard Vehicle'}</div>
            <div className="text-xs text-muted tabular-nums">{driver.vehiclePlate || 'DL-01-AB-1234'}</div>
          </div>
        </div>
      )}
    </aside>
  );
};
