import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import RestaurantBookingsPage from '../../../src/pages/restaurant/RestaurantBookingsPage.jsx';
import ShowingsTable from '../../../src/components/showings/ShowingsTable.jsx';
import '../../../src/index.css';

const params = new URLSearchParams(window.location.search);
const surface = params.get('surface');
const showings = Array.from({ length: 30 }, (_, index) => ({
  id: `pw-sfqa-${String(index + 1).padStart(2, '0')}`,
  listing_address: `PW-SFQA-${String(index + 1).padStart(2, '0')} Example Street`,
  scheduled_date: new Date(Date.now() + index * 86400000).toISOString(),
  scheduled_time: '10:30',
  contact_name: `Fixture Contact ${String(index + 1).padStart(2, '0')}`,
  status: index % 2 ? 'confirmed' : 'scheduled',
  notes: `Synthetic Playwright fixture ${index + 1}`,
}));

function App() {
  if (surface === 'showings-grid') {
    return <main className="mx-auto max-w-6xl p-6"><h1 className="mb-4 text-2xl font-bold">Showings</h1><ShowingsTable showings={showings} /></main>;
  }
  return <BrowserRouter><main className="mx-auto max-w-7xl p-6"><RestaurantBookingsPage /></main></BrowserRouter>;
}

createRoot(document.getElementById('root')).render(<App />);
