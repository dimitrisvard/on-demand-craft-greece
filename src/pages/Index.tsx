import React from 'react';
import TenantLandingPage from './TenantLandingPage';
import HomePage from './HomePage';
import { useTenant } from '../contexts/TenantContext';

// Tenant subdomains and custom domains keep their own landing page; the main site uses the
// rebuilt home page (docs/rebuild/mockups, screen "Home").
const Index = () => {
  const { isTenantSubdomain, isCustomDomain } = useTenant();
  if (isTenantSubdomain || isCustomDomain) return <TenantLandingPage />;
  return <HomePage />;
};

export default Index;
