import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { apiClient } from '../../api/client';
import { Job, Invoice, RawMaterial, OrderType } from '../../types';
import { AdminLayout, AdminTab } from './AdminLayout';
import { DashboardView } from './DashboardView';
import { InstructionsView } from './InstructionsView';
import { TrackingView } from './TrackingView';
import { OrderTypesView } from './OrderTypesView';
import { MarketingView } from './MarketingView';
import { WebsiteView } from './WebsiteView';
import { CashflowView } from './CashflowView';
import { BillingView } from './BillingView';
import { RbacView } from './RbacView';
import { UserSession } from '../../types';

export const ADMIN_TAB_ROUTES: Record<AdminTab, string> = {
  dashboard: '/admin/dashboard',
  instructions: '/admin/instruksi-spk',
  tracking: '/admin/tracking',
  orderTypes: '/admin/jenis-order',
  marketing: '/admin/marketing',
  website: '/admin/website',
  cashflow: '/admin/cashflow',
  billing: '/admin/invoice',
  rbac: '/admin/rbac',
};

const SLUG_TO_TAB: Record<string, AdminTab> = {
  dashboard: 'dashboard',
  'instruksi-spk': 'instructions',
  instruksi: 'instructions',
  instructions: 'instructions',
  tracking: 'tracking',
  'jenis-order': 'orderTypes',
  'order-types': 'orderTypes',
  ordertypes: 'orderTypes',
  marketing: 'marketing',
  website: 'website',
  cashflow: 'cashflow',
  invoice: 'billing',
  billing: 'billing',
  rbac: 'rbac',
};

const TAB_TITLES: Record<AdminTab, string> = {
  dashboard: 'Dashboard',
  instructions: 'Instruksi SPK',
  tracking: 'Tracking Produksi',
  orderTypes: 'Jenis Order & HPP',
  marketing: 'Marketing Sosmed',
  website: 'Website Publik',
  cashflow: 'Cashflow',
  billing: 'Invoice & Kwitansi',
  rbac: 'Manajemen RBAC',
};

export const AdminDashboard: React.FC = () => {
  const { tab } = useParams<{ tab?: string }>();
  const navigate = useNavigate();

  const currentTab: AdminTab = (tab && SLUG_TO_TAB[tab.toLowerCase()]) || 'dashboard';

  const [session, setSession] = useState<UserSession | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [rawMaterials, setRawMaterials] = useState<RawMaterial[]>([]);
  const [orderTypes, setOrderTypes] = useState<OrderType[]>([]);
  const [cashflow, setCashflow] = useState<any>({ summary: {}, per_spk: [], transactions: [] });
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);

  // Modals
  const [isCreateJobOpen, setIsCreateJobOpen] = useState(false);
  const [isCreateInvoiceOpen, setIsCreateInvoiceOpen] = useState(false);

  const handleTabChange = useCallback(
    (nextTab: AdminTab) => {
      const targetPath = ADMIN_TAB_ROUTES[nextTab] || ADMIN_TAB_ROUTES.dashboard;
      navigate(targetPath);
    },
    [navigate]
  );

  // Redirect unrecognized /admin/:tab slugs to canonical URL
  useEffect(() => {
    if (tab && !SLUG_TO_TAB[tab.toLowerCase()]) {
      navigate(ADMIN_TAB_ROUTES.dashboard, { replace: true });
    }
  }, [tab, navigate]);

  // Sync browser page title with active menu
  useEffect(() => {
    document.title = `${TAB_TITLES[currentTab]} — IMPOSSIBLE APPAREL`;
  }, [currentTab]);

  const loadAllData = useCallback(async () => {
    if (!session) return;
    try {
      const isSuperadmin = Boolean(session.is_superadmin || session.role === 'superadmin');
      const perms = new Set(session.permissions || []);
      const hasAny = (...keys: string[]) => isSuperadmin || keys.some((k) => perms.has(k));

      const [jobsRes, invRes, rmRes, otRes, cfRes] = await Promise.allSettled([
        hasAny('dashboard', 'instructions', 'tracking', 'billing')
          ? apiClient<{ jobs: Job[] }>('/api/admin/jobs')
          : Promise.resolve(null),
        hasAny('dashboard', 'billing')
          ? apiClient<{ invoices: Invoice[] }>('/api/admin/invoices')
          : Promise.resolve(null),
        hasAny('order_types')
          ? apiClient<{ raw_materials: RawMaterial[] }>('/api/admin/raw-materials')
          : Promise.resolve(null),
        hasAny('order_types', 'dashboard', 'instructions')
          ? apiClient<{ order_types: OrderType[] }>('/api/admin/order-types')
          : Promise.resolve(null),
        hasAny('dashboard', 'cashflow')
          ? apiClient<any>('/api/admin/cashflow')
          : Promise.resolve(null),
      ]);

      if (jobsRes.status === 'fulfilled' && jobsRes.value?.jobs) {
        setJobs(jobsRes.value.jobs);
        setSelectedJob((prev) => {
          if (!prev) return prev;
          return jobsRes.value!.jobs.find((j) => j.id === prev.id) || null;
        });
      }

      if (invRes.status === 'fulfilled' && invRes.value?.invoices) {
        setInvoices(invRes.value.invoices);
      }

      if (rmRes.status === 'fulfilled' && rmRes.value?.raw_materials) {
        setRawMaterials(rmRes.value.raw_materials);
      }

      if (otRes.status === 'fulfilled' && otRes.value?.order_types) {
        setOrderTypes(otRes.value.order_types);
      }

      if (cfRes.status === 'fulfilled' && cfRes.value) {
        setCashflow(cfRes.value);
      }
    } catch (err: any) {
      console.error('Error fetching admin data:', err);
    }
  }, [session]);

  useEffect(() => {
    if (!session) return;
    loadAllData();
    const interval = setInterval(loadAllData, 10000);
    return () => clearInterval(interval);
  }, [session, loadAllData]);

  return (
    <AdminLayout
      currentTab={currentTab}
      onTabChange={handleTabChange}
      onRefreshAll={loadAllData}
      onSessionLoaded={setSession}
    >
      {currentTab === 'dashboard' && (
        <DashboardView
          jobs={jobs}
          invoices={invoices}
          onNavigate={handleTabChange}
          onOpenNewJob={() => {
            setIsCreateJobOpen(true);
            handleTabChange('instructions');
          }}
          onOpenNewInvoice={() => {
            setIsCreateInvoiceOpen(true);
            handleTabChange('billing');
          }}
          onSelectJob={setSelectedJob}
        />
      )}

      {currentTab === 'instructions' && (
        <InstructionsView
          jobs={jobs}
          orderTypes={orderTypes}
          selectedJob={selectedJob}
          onSelectJob={setSelectedJob}
          onRefreshJobs={loadAllData}
          isCreateModalOpen={isCreateJobOpen}
          setIsCreateModalOpen={setIsCreateJobOpen}
        />
      )}

      {currentTab === 'tracking' && (
        <TrackingView jobs={jobs} onRefreshJobs={loadAllData} />
      )}

      {currentTab === 'orderTypes' && (
        <OrderTypesView
          rawMaterials={rawMaterials}
          orderTypes={orderTypes}
          onRefreshAll={loadAllData}
        />
      )}

      {currentTab === 'marketing' && <MarketingView />}

      {currentTab === 'website' && <WebsiteView />}

      {currentTab === 'cashflow' && (
        <CashflowView cashflow={cashflow} onRefreshAll={loadAllData} />
      )}

      {currentTab === 'billing' && (
        <BillingView
          invoices={invoices}
          jobs={jobs}
          onRefreshAll={loadAllData}
          isCreateModalOpen={isCreateInvoiceOpen}
          setIsCreateModalOpen={setIsCreateInvoiceOpen}
        />
      )}

      {currentTab === 'rbac' &&
        (session?.is_superadmin || session?.role === 'superadmin') && (
          <RbacView currentUsername={session.username} />
        )}
    </AdminLayout>
  );
};
