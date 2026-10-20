import React from 'react';
import { createRoot } from 'react-dom/client';
import { ClerkProvider, SignedIn, SignedOut, SignIn } from '@clerk/clerk-react';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import './styles.css';

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

if (!publishableKey) {
  throw new Error('Set VITE_CLERK_PUBLISHABLE_KEY in frontend/.env.local.');
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ClerkProvider publishableKey={publishableKey}>
      <SignedOut>
        <main className="signin-shell"><SignIn /></main>
      </SignedOut>
      <SignedIn>
        <BrowserRouter><App /></BrowserRouter>
      </SignedIn>
    </ClerkProvider>
  </React.StrictMode>,
);
