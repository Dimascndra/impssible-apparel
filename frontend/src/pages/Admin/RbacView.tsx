import React, { useEffect, useMemo, useState } from 'react';
import { apiClient } from '../../api/client';
import {
  RbacOverviewResponse,
  RbacPermissionMeta,
  RbacRole,
  RbacUser,
} from '../../types';
import {
  BrandCheckbox,
  BrandInput,
  BrandSearchInput,
  BrandSelect,
  BrandTextArea,
} from '../../components/BrandInputs';
import {
  ShieldCheck,
  Users,
  KeyRound,
  Plus,
  Pencil,
  Trash2,
  Check,
  Lock,
  AlertTriangle,
  RefreshCw,
  UserCheck,
  UserX,
  X,
  Layers,
} from 'lucide-react';

interface RbacViewProps {
  currentUsername: string;
}

type RbacSubTab = 'users' | 'roles';

interface ConfirmDeleteState {
  kind: 'user' | 'role';
  id: number;
  title: string;
  subtitle: string;
}

function sanitizeRoleSlug(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

export const RbacView: React.FC<RbacViewProps> = ({ currentUsername }) => {
  const [subTab, setSubTab] = useState<RbacSubTab>('users');
  const [overview, setOverview] = useState<RbacOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // Filters for Users tab
  const [userSearch, setUserSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');

  // User Create / Edit Modal State
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<RbacUser | null>(null);
  const [userForm, setUserForm] = useState({
    username: '',
    full_name: '',
    role: 'admin',
    password: '',
    is_active: true,
    use_custom_permissions: false,
    custom_permissions: [] as string[],
  });
  const [savingUser, setSavingUser] = useState(false);

  // Roles Tab State
  const [selectedRoleId, setSelectedRoleId] = useState<number | null>(null);
  const [roleDraftLabel, setRoleDraftLabel] = useState('');
  const [roleDraftDesc, setRoleDraftDesc] = useState('');
  const [roleDraftPerms, setRoleDraftPerms] = useState<string[]>([]);
  const [savingRole, setSavingRole] = useState(false);

  // Create Role Modal State
  const [createRoleOpen, setCreateRoleOpen] = useState(false);
  const [newRoleForm, setNewRoleForm] = useState({
    name: '',
    label: '',
    description: '',
    permissions: ['dashboard'] as string[],
  });
  const [creatingRole, setCreatingRole] = useState(false);

  // Delete Confirmation Modal
  const [confirmDelete, setConfirmDelete] = useState<ConfirmDeleteState | null>(null);
  const [deletingItem, setDeletingItem] = useState(false);

  const loadRbacData = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await apiClient<RbacOverviewResponse>('/api/admin/rbac');
      setOverview(data);
      if (data.roles.length > 0) {
        setSelectedRoleId((prev) => {
          if (prev && data.roles.some((r) => r.id === prev)) return prev;
          return data.roles[0].id;
        });
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal memuat data RBAC.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRbacData();
  }, []);

  const roles = overview?.roles ?? [];
  const users = overview?.users ?? [];
  const permissionsCatalog = overview?.permissions_catalog ?? [];

  const selectedRole: RbacRole | null = useMemo(() => {
    if (!roles.length) return null;
    return roles.find((r) => r.id === selectedRoleId) || roles[0];
  }, [roles, selectedRoleId]);

  useEffect(() => {
    if (!selectedRole) return;
    setRoleDraftLabel(selectedRole.label);
    setRoleDraftDesc(selectedRole.description || '');
    setRoleDraftPerms(selectedRole.permissions || []);
  }, [selectedRole]);

  const permissionLabelMap = useMemo(() => {
    const map = new Map<string, RbacPermissionMeta>();
    permissionsCatalog.forEach((p) => map.set(p.key, p));
    return map;
  }, [permissionsCatalog]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) ||
        (u.full_name || '').toLowerCase().includes(q) ||
        (u.role_label || u.role).toLowerCase().includes(q)
      );
    });
  }, [users, userSearch, roleFilter]);

  const activeUserCount = useMemo(
    () => users.filter((u) => u.is_active).length,
    [users]
  );

  const customRoleCount = useMemo(
    () => roles.filter((r) => !r.is_system).length,
    [roles]
  );

  const roleHasUnsavedChanges = useMemo(() => {
    if (!selectedRole) return false;
    if (roleDraftLabel.trim() !== selectedRole.label) return true;
    if ((roleDraftDesc || '').trim() !== (selectedRole.description || '').trim()) {
      return true;
    }
    const sortedA = [...roleDraftPerms].sort().join(',');
    const sortedB = [...(selectedRole.permissions || [])].sort().join(',');
    return sortedA !== sortedB;
  }, [selectedRole, roleDraftLabel, roleDraftDesc, roleDraftPerms]);

  const showNotice = (msg: string) => {
    setNoticeMsg(msg);
    setErrorMsg(null);
  };

  // --- User Modal Handlers ---
  const openCreateUserModal = () => {
    const defaultRole = roles.find((r) => r.name === 'admin')?.name || roles[0]?.name || 'admin';
    const roleObj = roles.find((r) => r.name === defaultRole);
    setEditingUser(null);
    setUserForm({
      username: '',
      full_name: '',
      role: defaultRole,
      password: '',
      is_active: true,
      use_custom_permissions: false,
      custom_permissions: roleObj?.permissions || ['dashboard'],
    });
    setUserModalOpen(true);
  };

  const openEditUserModal = (user: RbacUser) => {
    setEditingUser(user);
    setUserForm({
      username: user.username,
      full_name: user.full_name || '',
      role: user.role,
      password: '',
      is_active: user.is_active,
      use_custom_permissions: Array.isArray(user.custom_permissions),
      custom_permissions: Array.isArray(user.custom_permissions)
        ? [...user.custom_permissions]
        : [...(user.effective_permissions || [])],
    });
    setUserModalOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!editingUser && !userForm.username.trim()) {
      setErrorMsg('Username wajib diisi.');
      return;
    }
    if (!editingUser && userForm.password.length < 6) {
      setErrorMsg('Password pengguna baru minimal 6 karakter.');
      return;
    }
    if (editingUser && userForm.password && userForm.password.length < 6) {
      setErrorMsg('Password baru minimal 6 karakter.');
      return;
    }

    setSavingUser(true);
    try {
      const payloadCustomPerms =
        userForm.role === 'superadmin'
          ? null
          : userForm.use_custom_permissions
            ? userForm.custom_permissions.filter((k) => k !== 'rbac')
            : null;

      if (editingUser) {
        await apiClient(`/api/admin/rbac/users/${editingUser.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            full_name: userForm.full_name.trim(),
            role: userForm.role,
            is_active: userForm.is_active,
            password: userForm.password.trim() ? userForm.password : undefined,
            custom_permissions: payloadCustomPerms,
          }),
        });
        showNotice(`Akun @${editingUser.username} berhasil diperbarui.`);
      } else {
        await apiClient('/api/admin/rbac/users', {
          method: 'POST',
          body: JSON.stringify({
            username: userForm.username.trim(),
            full_name: userForm.full_name.trim(),
            password: userForm.password,
            role: userForm.role,
            is_active: userForm.is_active,
            custom_permissions: payloadCustomPerms,
          }),
        });
        showNotice(`Akun baru @${userForm.username.trim()} berhasil dibuat.`);
      }
      setUserModalOpen(false);
      await loadRbacData();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal menyimpan data pengguna.');
    } finally {
      setSavingUser(false);
    }
  };

  const handleQuickToggleUserStatus = async (user: RbacUser) => {
    setErrorMsg(null);
    try {
      await apiClient(`/api/admin/rbac/users/${user.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          is_active: !user.is_active,
        }),
      });
      showNotice(
        `Akun @${user.username} berhasil ${!user.is_active ? 'diaktifkan' : 'dinonaktifkan'}.`
      );
      await loadRbacData();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal mengubah status pengguna.');
    }
  };

  // --- Role Matrix & Create Handlers ---
  const toggleDraftPerm = (key: string) => {
    if (!selectedRole) return;
    if (selectedRole.name === 'superadmin') return;
    const meta = permissionLabelMap.get(key);
    if (meta?.superadmin_only) return;

    setRoleDraftPerms((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  const handleSaveSelectedRole = async () => {
    if (!selectedRole) return;
    if (!roleDraftLabel.trim()) {
      setErrorMsg('Label role wajib diisi.');
      return;
    }

    setSavingRole(true);
    setErrorMsg(null);
    try {
      await apiClient(`/api/admin/rbac/roles/${selectedRole.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          label: roleDraftLabel.trim(),
          description: roleDraftDesc.trim(),
          permissions: roleDraftPerms,
        }),
      });
      showNotice(`Hak akses role "${roleDraftLabel.trim()}" berhasil disimpan.`);
      await loadRbacData();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal menyimpan konfigurasi role.');
    } finally {
      setSavingRole(false);
    }
  };

  const handleCreateCustomRole = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSlug = sanitizeRoleSlug(newRoleForm.name || newRoleForm.label);
    if (!cleanSlug) {
      setErrorMsg('Slug role wajib diisi dengan huruf kecil/angka.');
      return;
    }
    if (!newRoleForm.label.trim()) {
      setErrorMsg('Nama tampilan role wajib diisi.');
      return;
    }

    setCreatingRole(true);
    setErrorMsg(null);
    try {
      const res = await apiClient<{ ok: boolean; role?: RbacRole }>('/api/admin/rbac/roles', {
        method: 'POST',
        body: JSON.stringify({
          name: cleanSlug,
          label: newRoleForm.label.trim(),
          description: newRoleForm.description.trim(),
          permissions: newRoleForm.permissions,
        }),
      });
      setCreateRoleOpen(false);
      setNewRoleForm({
        name: '',
        label: '',
        description: '',
        permissions: ['dashboard'],
      });
      showNotice(`Role kustom "${cleanSlug}" berhasil ditambahkan.`);
      await loadRbacData();
      if (res?.role?.id) {
        setSelectedRoleId(res.role.id);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal membuat role kustom.');
    } finally {
      setCreatingRole(false);
    }
  };

  const handleExecuteDelete = async () => {
    if (!confirmDelete) return;
    setDeletingItem(true);
    setErrorMsg(null);
    try {
      if (confirmDelete.kind === 'user') {
        await apiClient(`/api/admin/rbac/users/${confirmDelete.id}`, {
          method: 'DELETE',
        });
        showNotice(`${confirmDelete.title} berhasil dihapus.`);
      } else {
        await apiClient(`/api/admin/rbac/roles/${confirmDelete.id}`, {
          method: 'DELETE',
        });
        showNotice(`${confirmDelete.title} berhasil dihapus.`);
        setSelectedRoleId(null);
      }
      setConfirmDelete(null);
      await loadRbacData();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal menghapus data.');
    } finally {
      setDeletingItem(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl bg-gradient-to-br from-[#0d0d10] via-[#151519] to-[#1e1214] border border-[#2b2b33] text-white p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-[#ff1b1b]/15 border border-[#ff1b1b]/35 text-[#ff8888] text-[11px] font-bold uppercase tracking-wider">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Eksklusif Superadmin · Kontrol Akses Penuh</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight">
              Manajemen RBAC & Hak Akses Modul
            </h2>
            <p className="text-xs sm:text-sm text-neutral-300 max-w-2xl leading-relaxed">
              Kelola role sistem maupun role kustom, atur matriks izin akses tiap modul dashboard &amp; workspace desain, serta atur akun pengguna aktif secara langsung.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={loadRbacData}
              disabled={loading}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white transition disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Segarkan</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSubTab('roles');
                setCreateRoleOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#27272f] hover:bg-[#34343f] border border-white/15 text-xs font-semibold text-white transition"
            >
              <Layers className="w-3.5 h-3.5 text-[#d4af37]" />
              <span>Role Kustom</span>
            </button>
            <button
              type="button"
              onClick={openCreateUserModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#ff1b1b] hover:bg-[#d91414] text-xs font-bold text-white shadow-lg shadow-[#ff1b1b]/20 transition"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Pengguna</span>
            </button>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#d8d5ce] rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
              Total Pengguna
            </span>
            <Users className="w-4 h-4 text-[#0d0d10]" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-neutral-900">{users.length}</div>
          <div className="mt-1 text-[11px] text-neutral-500">Terdaftar di PostgreSQL</div>
        </div>

        <div className="bg-white border border-[#d8d5ce] rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
              Akun Aktif
            </span>
            <UserCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-emerald-700">{activeUserCount}</div>
          <div className="mt-1 text-[11px] text-neutral-500">
            {users.length - activeUserCount} akun dinonaktifkan
          </div>
        </div>

        <div className="bg-white border border-[#d8d5ce] rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
              Role Tersedia
            </span>
            <KeyRound className="w-4 h-4 text-[#b41f1a]" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-neutral-900">{roles.length}</div>
          <div className="mt-1 text-[11px] text-neutral-500">
            {roles.length - customRoleCount} sistem · {customRoleCount} kustom
          </div>
        </div>

        <div className="bg-white border border-[#d8d5ce] rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
              Sesi Superadmin
            </span>
            <ShieldCheck className="w-4 h-4 text-[#b8860b]" />
          </div>
          <div className="mt-2 text-lg font-extrabold text-neutral-900 truncate">
            @{currentUsername}
          </div>
          <div className="mt-1 text-[11px] text-[#9b6b00] font-semibold">
            Akses penuh seluruh 10 modul
          </div>
        </div>
      </div>

      {/* Status Alerts */}
      {errorMsg && (
        <div className="flex items-start justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span className="font-medium leading-relaxed">{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="p-1 rounded-lg hover:bg-red-100 text-red-600"
            aria-label="Tutup pesan error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {noticeMsg && (
        <div className="flex items-start justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
          <div className="flex items-start gap-2.5">
            <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span className="font-medium leading-relaxed">{noticeMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setNoticeMsg(null)}
            className="p-1 rounded-lg hover:bg-emerald-100 text-emerald-600"
            aria-label="Tutup notifikasi"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Sub-Tabs Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-xl bg-[#e3dfd6] border border-[#d3cec3]">
          <button
            type="button"
            onClick={() => setSubTab('users')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition ${
              subTab === 'users'
                ? 'bg-[#101011] text-white shadow-sm'
                : 'text-neutral-700 hover:text-neutral-900'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Manajemen Pengguna ({users.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('roles')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition ${
              subTab === 'roles'
                ? 'bg-[#101011] text-white shadow-sm'
                : 'text-neutral-700 hover:text-neutral-900'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Role &amp; Matriks Hak Akses ({roles.length})</span>
          </button>
        </div>
      </div>

      {/* TAB 1: USERS MANAGEMENT */}
      {subTab === 'users' && (
        <div className="bg-white border border-[#d8d5ce] rounded-2xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-[#ece9e1] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
              <div className="w-full sm:w-72 relative">
                <BrandSearchInput
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Cari username atau nama..."
                />
                {userSearch && (
                  <button
                    type="button"
                    onClick={() => setUserSearch('')}
                    aria-label="Reset pencarian"
                    className="absolute inset-y-0 right-2 flex items-center text-neutral-400 hover:text-neutral-700"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <div className="w-full sm:w-52">
                <BrandSelect
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  inputSize="md"
                >
                  <option value="ALL">Semua Role</option>
                  {roles.map((r) => (
                    <option key={r.name} value={r.name}>
                      {r.label} ({r.name})
                    </option>
                  ))}
                </BrandSelect>
              </div>
            </div>
            <button
              type="button"
              onClick={openCreateUserModal}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#101011] hover:bg-[#27272c] text-white text-xs font-bold transition shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Buat Akun</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#f8f7f4] border-b border-[#e5e2da] text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                  <th className="py-3 px-4">Pengguna</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Hak Akses Efektif</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efede7] text-xs">
                {loading && !users.length ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-neutral-500">
                      Memuat daftar pengguna RBAC...
                    </td>
                  </tr>
                ) : filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-neutral-500">
                      Tidak ada pengguna yang cocok dengan filter pencarian.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((user) => {
                    const isOwnerSuperadmin = user.username === 'd.candra';
                    const isSelf = user.username === currentUsername;
                    const hasCustomOverride = Array.isArray(user.custom_permissions);
                    return (
                      <tr key={user.id} className="hover:bg-[#faf9f6] transition-colors">
                        <td className="py-3.5 px-4 align-top">
                          <div className="flex items-center gap-2.5">
                            <div
                              className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-extrabold shrink-0 ${
                                user.role === 'superadmin'
                                  ? 'bg-[#101011] text-[#d4af37] border border-[#d4af37]/40'
                                  : 'bg-[#f1efe9] text-neutral-700'
                              }`}
                            >
                              {user.username.slice(0, 2).toUpperCase()}
                            </div>
                            <div>
                              <div className="font-bold text-neutral-900 flex items-center gap-1.5 flex-wrap">
                                <span>{user.full_name || user.username}</span>
                                {isOwnerSuperadmin && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#101011] text-[#d4af37] text-[10px] font-bold">
                                    <ShieldCheck className="w-2.5 h-2.5" />
                                    Pemilik Sistem
                                  </span>
                                )}
                                {isSelf && !isOwnerSuperadmin && (
                                  <span className="px-1.5 py-0.5 rounded bg-neutral-200 text-neutral-700 text-[10px] font-semibold">
                                    Anda
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-neutral-500 font-mono">
                                @{user.username}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 align-top">
                          <span
                            className={`inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                              user.role === 'superadmin'
                                ? 'bg-[#ff1b1b]/10 text-[#b41f1a] border border-[#ff1b1b]/25'
                                : user.role === 'admin'
                                  ? 'bg-neutral-900 text-white'
                                  : user.role === 'design'
                                    ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                    : 'bg-sky-50 text-sky-800 border border-sky-200'
                            }`}
                          >
                            {user.role_label || user.role}
                          </span>
                          <div className="mt-1 text-[10px] font-mono text-neutral-400">
                            {user.role}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 align-top max-w-md">
                          <div className="mb-1.5 flex items-center gap-1.5">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                hasCustomOverride
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-neutral-100 text-neutral-600'
                              }`}
                            >
                              {hasCustomOverride
                                ? `Override Kustom (${user.effective_permissions.length} modul)`
                                : `Ikuti Role (${user.effective_permissions.length} modul)`}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {user.effective_permissions.slice(0, 6).map((permKey) => (
                              <span
                                key={permKey}
                                className="px-2 py-0.5 rounded-md bg-[#f5f4f0] border border-[#e3dfd6] text-[10px] font-medium text-neutral-700"
                              >
                                {permissionLabelMap.get(permKey)?.label || permKey}
                              </span>
                            ))}
                            {user.effective_permissions.length > 6 && (
                              <span className="px-2 py-0.5 rounded-md bg-neutral-100 text-[10px] font-semibold text-neutral-600">
                                +{user.effective_permissions.length - 6} lainnya
                              </span>
                            )}
                            {user.effective_permissions.length === 0 && (
                              <span className="text-[11px] text-neutral-400 italic">
                                Tidak ada akses modul
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 align-top">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                              user.is_active
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-red-50 text-red-700 border border-red-200'
                            }`}
                          >
                            {user.is_active ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 align-top text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditUserModal(user)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#d8d5ce] hover:border-neutral-400 bg-white text-neutral-800 text-[11px] font-semibold transition"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                            {!isOwnerSuperadmin && !isSelf && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleQuickToggleUserStatus(user)}
                                  title={user.is_active ? 'Nonaktifkan Akun' : 'Aktifkan Akun'}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#d8d5ce] hover:bg-neutral-50 text-neutral-700 text-[11px] font-semibold transition"
                                >
                                  {user.is_active ? (
                                    <UserX className="w-3 h-3 text-amber-600" />
                                  ) : (
                                    <UserCheck className="w-3 h-3 text-emerald-600" />
                                  )}
                                  <span>{user.is_active ? 'Nonaktifkan' : 'Aktifkan'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmDelete({
                                      kind: 'user',
                                      id: user.id,
                                      title: `Akun @${user.username}`,
                                      subtitle: `Pengguna ini akan dihapus permanen dari sistem RBAC.`,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 hover:bg-red-50 text-red-700 text-[11px] font-semibold transition"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Hapus</span>
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: ROLES & PERMISSION MATRIX */}
      {subTab === 'roles' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Role List Sidebar */}
          <div className="lg:col-span-4 space-y-3">
            <div className="bg-white border border-[#d8d5ce] rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-neutral-900">Daftar Role</h3>
                <button
                  type="button"
                  onClick={() => setCreateRoleOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#101011] hover:bg-[#27272c] text-white text-[11px] font-bold transition"
                >
                  <Plus className="w-3 h-3" />
                  <span>Tambah Role</span>
                </button>
              </div>

              <div className="space-y-2">
                {roles.map((role) => {
                  const isSelected = selectedRole?.id === role.id;
                  return (
                    <button
                      key={role.id}
                      type="button"
                      onClick={() => setSelectedRoleId(role.id)}
                      className={`w-full text-left p-3.5 rounded-xl border transition ${
                        isSelected
                          ? 'bg-[#101011] text-white border-[#101011] shadow-sm'
                          : 'bg-[#faf9f6] hover:bg-[#f2f0ea] text-neutral-800 border-[#e2dfd7]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-xs flex items-center gap-1.5">
                            <span>{role.label}</span>
                            {role.name === 'superadmin' && (
                              <ShieldCheck className="w-3.5 h-3.5 text-[#d4af37]" />
                            )}
                          </div>
                          <div
                            className={`text-[10px] font-mono mt-0.5 ${
                              isSelected ? 'text-neutral-400' : 'text-neutral-500'
                            }`}
                          >
                            {role.name}
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            role.is_system
                              ? isSelected
                                ? 'bg-white/15 text-neutral-200'
                                : 'bg-neutral-200 text-neutral-700'
                              : isSelected
                                ? 'bg-[#ff1b1b] text-white'
                                : 'bg-red-50 text-[#b41f1a] border border-red-200'
                          }`}
                        >
                          {role.is_system ? 'Sistem' : 'Kustom'}
                        </span>
                      </div>

                      <div
                        className={`mt-2.5 flex items-center justify-between text-[11px] ${
                          isSelected ? 'text-neutral-300' : 'text-neutral-500'
                        }`}
                      >
                        <span>{role.permissions.length} modul aktif</span>
                        <span>{role.user_count} pengguna</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Selected Role Matrix Editor */}
          <div className="lg:col-span-8">
            {selectedRole ? (
              <div className="bg-white border border-[#d8d5ce] rounded-2xl p-5 sm:p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-[#ece9e1] pb-4">
                  <div className="space-y-1 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base font-bold text-neutral-900">
                        Konfigurasi Role: {selectedRole.label}
                      </h3>
                      <span className="px-2 py-0.5 rounded bg-neutral-100 text-neutral-600 font-mono text-[11px]">
                        {selectedRole.name}
                      </span>
                    </div>
                    <p className="text-xs text-neutral-500">
                      {selectedRole.name === 'superadmin'
                        ? 'Role Superadmin selalu memiliki akses penuh ke seluruh 10 modul termasuk Manajemen RBAC.'
                        : 'Centang modul yang diizinkan untuk role ini. Perubahan langsung berlaku ke seluruh user dengan role ini.'}
                    </p>
                  </div>

                  {!selectedRole.is_system && (
                    <button
                      type="button"
                      disabled={selectedRole.user_count > 0}
                      onClick={() =>
                        setConfirmDelete({
                          kind: 'role',
                          id: selectedRole.id,
                          title: `Role "${selectedRole.label}" (${selectedRole.name})`,
                          subtitle:
                            'Role kustom ini akan dihapus permanen dari database.',
                        })
                      }
                      title={
                        selectedRole.user_count > 0
                          ? 'Pindahkan pengguna terlebih dahulu sebelum menghapus role'
                          : 'Hapus role kustom'
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-red-200 hover:bg-red-50 text-red-700 text-xs font-bold transition disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus Role</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600 mb-1.5">
                      Nama Tampilan Role
                    </label>
                    <BrandInput
                      value={roleDraftLabel}
                      onChange={(e) => setRoleDraftLabel(e.target.value)}
                      disabled={selectedRole.name === 'superadmin'}
                      placeholder="Contoh: Kasir & Keuangan"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600 mb-1.5">
                      Deskripsi Singkat
                    </label>
                    <BrandInput
                      value={roleDraftDesc}
                      onChange={(e) => setRoleDraftDesc(e.target.value)}
                      disabled={selectedRole.name === 'superadmin'}
                      placeholder="Catatan tanggung jawab role..."
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-600">
                      Matriks Izin Modul ({roleDraftPerms.length}/{permissionsCatalog.length})
                    </span>
                    {selectedRole.name !== 'superadmin' && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setRoleDraftPerms(
                              permissionsCatalog
                                .filter((p) => !p.superadmin_only)
                                .map((p) => p.key)
                            )
                          }
                          className="text-[11px] font-bold text-[#b41f1a] hover:underline"
                        >
                          Pilih Semua Non-Superadmin
                        </button>
                        <span className="text-neutral-300">|</span>
                        <button
                          type="button"
                          onClick={() => setRoleDraftPerms([])}
                          className="text-[11px] font-semibold text-neutral-500 hover:underline"
                        >
                          Kosongkan
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {permissionsCatalog.map((perm) => {
                      const isSuperRole = selectedRole.name === 'superadmin';
                      const locked = isSuperRole || perm.superadmin_only;
                      const checked = isSuperRole || roleDraftPerms.includes(perm.key);

                      return (
                        <label
                          key={perm.key}
                          className={`flex items-start gap-3 p-3.5 rounded-xl border transition select-none ${
                            locked
                              ? 'bg-neutral-50 border-neutral-200 cursor-not-allowed opacity-85'
                              : checked
                                ? 'bg-[#fff8f8] border-[#ff1b1b]/35 cursor-pointer'
                                : 'bg-white border-[#e2dfd7] hover:border-neutral-400 cursor-pointer'
                          }`}
                        >
                          <div className="pt-0.5">
                            <BrandCheckbox
                              checked={checked}
                              disabled={locked}
                              onChange={() => toggleDraftPerm(perm.key)}
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-bold text-neutral-900">
                                {perm.label}
                              </span>
                              <span className="text-[10px] font-mono text-neutral-400">
                                {perm.key}
                              </span>
                              {perm.superadmin_only && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#101011] text-[#d4af37] text-[9px] font-bold">
                                  <Lock className="w-2.5 h-2.5" />
                                  Superadmin Only
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-[11px] text-neutral-500 leading-relaxed">
                              {perm.description}
                            </p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {selectedRole.name !== 'superadmin' && (
                  <div className="pt-2 border-t border-[#ece9e1] flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-neutral-500">
                      {roleHasUnsavedChanges ? (
                        <span className="text-amber-700 font-semibold">
                          Ada perubahan matriks yang belum disimpan.
                        </span>
                      ) : (
                        <span>Matriks hak akses sinkron dengan database.</span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={handleSaveSelectedRole}
                      disabled={savingRole || !roleHasUnsavedChanges}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#ff1b1b] hover:bg-[#d91414] text-white text-xs font-bold transition disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <Check className="w-4 h-4" />
                      <span>{savingRole ? 'Menyimpan...' : 'Simpan Matriks Role'}</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-white border border-[#d8d5ce] rounded-2xl p-10 text-center text-xs text-neutral-500">
                Pilih salah satu role untuk melihat matriks hak akses.
              </div>
            )}
          </div>
        </div>
      )}

      {/* CREATE / EDIT USER MODAL */}
      {userModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="w-full max-w-2xl bg-white border border-[#d8d5ce] rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-5 py-4 border-b border-[#ece9e1] flex items-center justify-between bg-[#faf9f6]">
              <div>
                <h3 className="text-sm font-extrabold text-neutral-900">
                  {editingUser ? `Edit Pengguna @${editingUser.username}` : 'Tambah Pengguna Baru'}
                </h3>
                <p className="text-[11px] text-neutral-500">
                  Tetapkan role dan hak akses khusus bila diperlukan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUserModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-neutral-200 text-neutral-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveUser} className="p-5 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600 mb-1.5">
                    Username
                  </label>
                  <BrandInput
                    value={userForm.username}
                    onChange={(e) =>
                      setUserForm((prev) => ({ ...prev, username: e.target.value }))
                    }
                    disabled={Boolean(editingUser)}
                    placeholder="Contoh: kasir_rini"
                    required={!editingUser}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600 mb-1.5">
                    Nama Lengkap
                  </label>
                  <BrandInput
                    value={userForm.full_name}
                    onChange={(e) =>
                      setUserForm((prev) => ({ ...prev, full_name: e.target.value }))
                    }
                    placeholder="Contoh: Rini Astuti"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600 mb-1.5">
                    Role
                  </label>
                  <BrandSelect
                    value={userForm.role}
                    onChange={(e) => {
                      const nextRole = e.target.value;
                      const foundRole = roles.find((r) => r.name === nextRole);
                      setUserForm((prev) => ({
                        ...prev,
                        role: nextRole,
                        custom_permissions: prev.use_custom_permissions
                          ? prev.custom_permissions
                          : foundRole?.permissions || ['dashboard'],
                      }));
                    }}
                    disabled={editingUser?.username === 'd.candra'}
                  >
                    {roles.map((r) => (
                      <option key={r.name} value={r.name}>
                        {r.label} ({r.name})
                      </option>
                    ))}
                  </BrandSelect>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600 mb-1.5">
                    {editingUser ? 'Reset Password (Opsional)' : 'Password'}
                  </label>
                  <BrandInput
                    type="password"
                    value={userForm.password}
                    onChange={(e) =>
                      setUserForm((prev) => ({ ...prev, password: e.target.value }))
                    }
                    placeholder={
                      editingUser
                        ? 'Kosongkan jika tidak diganti'
                        : 'Minimal 6 karakter'
                    }
                    required={!editingUser}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-6 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-neutral-800 cursor-pointer">
                  <BrandCheckbox
                    checked={userForm.is_active}
                    disabled={
                      editingUser?.username === 'd.candra' ||
                      editingUser?.username === currentUsername
                    }
                    onChange={(e) =>
                      setUserForm((prev) => ({ ...prev, is_active: e.target.checked }))
                    }
                  />
                  <span>Akun Aktif (diizinkan login)</span>
                </label>

                {userForm.role !== 'superadmin' && (
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-neutral-800 cursor-pointer">
                    <BrandCheckbox
                      checked={userForm.use_custom_permissions}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        const foundRole = roles.find((r) => r.name === userForm.role);
                        setUserForm((prev) => ({
                          ...prev,
                          use_custom_permissions: checked,
                          custom_permissions:
                            checked && prev.custom_permissions.length === 0
                              ? foundRole?.permissions || ['dashboard']
                              : prev.custom_permissions,
                        }));
                      }}
                    />
                    <span>Override Hak Akses Khusus Akun Ini</span>
                  </label>
                )}
              </div>

              {userForm.role !== 'superadmin' && userForm.use_custom_permissions && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 space-y-2.5">
                  <div className="text-[11px] font-bold text-amber-900">
                    Pilih modul khusus untuk akun ini (menggantikan default role):
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {permissionsCatalog
                      .filter((p) => !p.superadmin_only)
                      .map((perm) => {
                        const checked = userForm.custom_permissions.includes(perm.key);
                        return (
                          <label
                            key={perm.key}
                            className="flex items-center gap-2 p-2 rounded-lg bg-white border border-[#e5e2da] text-xs cursor-pointer"
                          >
                            <BrandCheckbox
                              checked={checked}
                              onChange={() =>
                                setUserForm((prev) => ({
                                  ...prev,
                                  custom_permissions: checked
                                    ? prev.custom_permissions.filter((k) => k !== perm.key)
                                    : [...prev.custom_permissions, perm.key],
                                }))
                              }
                            />
                            <span className="font-semibold text-neutral-800">
                              {perm.label}
                            </span>
                          </label>
                        );
                      })}
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-[#ece9e1] flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setUserModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-[#d8d5ce] text-xs font-bold text-neutral-700 hover:bg-neutral-50 transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingUser}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#ff1b1b] hover:bg-[#d91414] text-white text-xs font-bold transition disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{savingUser ? 'Menyimpan...' : 'Simpan Pengguna'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CREATE CUSTOM ROLE MODAL */}
      {createRoleOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="w-full max-w-xl bg-white border border-[#d8d5ce] rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-5 py-4 border-b border-[#ece9e1] flex items-center justify-between bg-[#faf9f6]">
              <div>
                <h3 className="text-sm font-extrabold text-neutral-900">
                  Tambah Role Kustom Baru
                </h3>
                <p className="text-[11px] text-neutral-500">
                  Buat template role dengan kombinasi modul sesuai struktur tim.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateRoleOpen(false)}
                className="p-1.5 rounded-lg hover:bg-neutral-200 text-neutral-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateCustomRole} className="p-5 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600 mb-1.5">
                    Nama Tampilan Role
                  </label>
                  <BrandInput
                    value={newRoleForm.label}
                    onChange={(e) => {
                      const val = e.target.value;
                      setNewRoleForm((prev) => ({
                        ...prev,
                        label: val,
                        name: prev.name ? prev.name : sanitizeRoleSlug(val),
                      }));
                    }}
                    placeholder="Contoh: Kasir & Finance"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600 mb-1.5">
                    Slug Role (Unik)
                  </label>
                  <BrandInput
                    value={newRoleForm.name}
                    onChange={(e) =>
                      setNewRoleForm((prev) => ({
                        ...prev,
                        name: sanitizeRoleSlug(e.target.value),
                      }))
                    }
                    placeholder="Contoh: kasir_finance"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600 mb-1.5">
                  Deskripsi
                </label>
                <BrandTextArea
                  rows={2}
                  value={newRoleForm.description}
                  onChange={(e) =>
                    setNewRoleForm((prev) => ({ ...prev, description: e.target.value }))
                  }
                  placeholder="Hak akses khusus tim..."
                />
              </div>

              <div>
                <span className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600 mb-2">
                  Modul yang Diizinkan
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {permissionsCatalog
                    .filter((p) => !p.superadmin_only)
                    .map((perm) => {
                      const checked = newRoleForm.permissions.includes(perm.key);
                      return (
                        <label
                          key={perm.key}
                          className="flex items-center gap-2 p-2.5 rounded-xl border border-[#e2dfd7] hover:border-neutral-400 text-xs cursor-pointer"
                        >
                          <BrandCheckbox
                            checked={checked}
                            onChange={() =>
                              setNewRoleForm((prev) => ({
                                ...prev,
                                permissions: checked
                                  ? prev.permissions.filter((k) => k !== perm.key)
                                  : [...prev.permissions, perm.key],
                              }))
                            }
                          />
                          <span className="font-semibold text-neutral-800">
                            {perm.label}
                          </span>
                        </label>
                      );
                    })}
                </div>
              </div>

              <div className="pt-3 border-t border-[#ece9e1] flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setCreateRoleOpen(false)}
                  className="px-4 py-2 rounded-xl border border-[#d8d5ce] text-xs font-bold text-neutral-700 hover:bg-neutral-50 transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={creatingRole}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#ff1b1b] hover:bg-[#d91414] text-white text-xs font-bold transition disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{creatingRole ? 'Menyimpan...' : 'Buat Role'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white border border-[#d8d5ce] rounded-2xl shadow-2xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-red-600" />
              </div>
              <div>
                <h4 className="text-sm font-extrabold text-neutral-900">
                  Konfirmasi Hapus {confirmDelete.title}
                </h4>
                <p className="mt-1 text-xs text-neutral-600 leading-relaxed">
                  {confirmDelete.subtitle}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-3.5 py-2 rounded-xl border border-[#d8d5ce] text-xs font-bold text-neutral-700 hover:bg-neutral-50 transition"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleExecuteDelete}
                disabled={deletingItem}
                className="px-4 py-2 rounded-xl bg-[#ff1b1b] hover:bg-[#d91414] text-white text-xs font-bold transition disabled:opacity-50"
              >
                {deletingItem ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
