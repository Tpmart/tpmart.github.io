import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Database,
  Edit3,
  Eye,
  EyeOff,
  History,
  LayoutTemplate,
  Palette,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  Sliders,
  Tags,
  Trash2,
} from 'lucide-react';
import type { LayoutConfig, NavTabConfig, StoreState } from '../types/pos';
import { DEFAULT_PET_TYPES, PET_CATEGORIES } from '../types/pos';
import {
  createDefaultLayoutConfig,
  createDefaultNavTabs,
} from '../data/seed';
import { getStoreCategories, getStorePetTypes } from '../utils/posLogic';
import { exportMasterBackupFile } from '../utils/excelBackup';
import type { ThemeMode } from '../utils/themeCookie';

interface MaintainViewProps {
  storeState: StoreState;
  theme: ThemeMode;
  onSaveMaintain: (payload: {
    storeName?: string;
    storeAddress?: string;
    storePhone?: string;
    categories?: string[];
    petTypes?: string[];
    categoryRenames?: Record<string, string>;
    layoutConfig?: LayoutConfig;
    logNote?: string;
  }) => Promise<void>;
  onRequestAdminAction: (action: 'format' | 'clear-sales') => void;
}

type MaintainSection = 'branding' | 'navigation' | 'catalog' | 'logs' | 'database';

const ICON_OPTIONS = [
  'ShoppingCart',
  'History',
  'FileText',
  'Package',
  'Boxes',
  'BarChart3',
  'Smartphone',
  'Monitor',
  'Sliders',
  'Tag',
  'Sparkles',
  'HeartPulse',
];

const COLOR_PRESETS = [
  { label: 'Blue', value: '#2563eb' },
  { label: 'Indigo', value: '#4f46e5' },
  { label: 'Violet', value: '#7c3aed' },
  { label: 'Cyan', value: '#0891b2' },
  { label: 'Amber', value: '#d97706' },
  { label: 'Rose', value: '#e11d48' },
  { label: 'Slate', value: '#334155' },
];

export function MaintainView({
  storeState,
  theme,
  onSaveMaintain,
  onRequestAdminAction,
}: MaintainViewProps) {
  const [section, setSection] = useState<MaintainSection>('branding');
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [layoutDraft, setLayoutDraft] = useState<LayoutConfig>(
    () => storeState.layoutConfig ?? createDefaultLayoutConfig(),
  );
  const [storeAddressDraft, setStoreAddressDraft] = useState(
    storeState.storeAddress,
  );
  const [storePhoneDraft, setStorePhoneDraft] = useState(
    storeState.storePhone,
  );

  const [categoriesDraft, setCategoriesDraft] = useState<string[]>(() =>
    getStoreCategories(storeState),
  );
  const [petTypesDraft, setPetTypesDraft] = useState<string[]>(() =>
    getStorePetTypes(storeState),
  );
  const [categoryRenames, setCategoryRenames] = useState<Record<string, string>>({});
  const [editingCategoryIdx, setEditingCategoryIdx] = useState<number | null>(null);
  const [editingCategoryText, setEditingCategoryText] = useState('');
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [newPetTypeInput, setNewPetTypeInput] = useState('');
  const [logSearch, setLogSearch] = useState('');

  useEffect(() => {
    setLayoutDraft(storeState.layoutConfig ?? createDefaultLayoutConfig());
    setStoreAddressDraft(storeState.storeAddress);
    setStorePhoneDraft(storeState.storePhone);
    setCategoriesDraft(getStoreCategories(storeState));
    setPetTypesDraft(getStorePetTypes(storeState));
    setCategoryRenames({});
  }, [storeState]);

  const handleSaveAll = async (note?: string) => {
    setSaving(true);
    setStatusMsg(null);
    try {
      await onSaveMaintain({
        storeName: layoutDraft.posBrandName.trim() || 'Tharushi Pet Mart POS',
        storeAddress: storeAddressDraft.trim(),
        storePhone: storePhoneDraft.trim(),
        categories: categoriesDraft,
        petTypes: petTypesDraft,
        categoryRenames:
          Object.keys(categoryRenames).length > 0 ? categoryRenames : undefined,
        layoutConfig: layoutDraft,
        logNote: note || 'Saved layout, texts, categories & configuration in Maintain',
      });
      setCategoryRenames({});
      setStatusMsg({ type: 'success', text: 'Changes saved & synced across POS.' });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save settings',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = async () => {
    const defLayout = createDefaultLayoutConfig();
    setLayoutDraft(defLayout);
    setCategoriesDraft([...PET_CATEGORIES]);
    setPetTypesDraft([...DEFAULT_PET_TYPES]);
    setCategoryRenames({});
    setSaving(true);
    setStatusMsg(null);
    try {
      await onSaveMaintain({
        storeName: defLayout.posBrandName,
        categories: [...PET_CATEGORIES],
        petTypes: [...DEFAULT_PET_TYPES],
        layoutConfig: defLayout,
        logNote: 'Reset POS layout & categories to default values',
      });
      setStatusMsg({ type: 'success', text: 'Restored default POS layout & categories.' });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Reset failed',
      });
    } finally {
      setSaving(false);
    }
  };

  const updateNavTab = (
    idx: number,
    patch: Partial<NavTabConfig>,
  ) => {
    setLayoutDraft((prev) => ({
      ...prev,
      navTabs: prev.navTabs.map((t, i) => (i === idx ? { ...t, ...patch } : t)),
    }));
  };

  const moveNavTab = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= layoutDraft.navTabs.length) return;
    setLayoutDraft((prev) => {
      const copy = [...prev.navTabs];
      const [moved] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, moved);
      return { ...prev, navTabs: copy };
    });
  };

  const handleAddCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newCategoryInput.trim().toUpperCase();
    if (!clean || categoriesDraft.includes(clean)) return;
    setCategoriesDraft((prev) => [...prev, clean]);
    setNewCategoryInput('');
  };

  const handleCommitRenameCategory = (idx: number) => {
    const oldName = categoriesDraft[idx];
    const nextName = editingCategoryText.trim().toUpperCase();
    setEditingCategoryIdx(null);
    if (!nextName || nextName === oldName || categoriesDraft.includes(nextName)) {
      return;
    }
    setCategoriesDraft((prev) => prev.map((c, i) => (i === idx ? nextName : c)));
    setCategoryRenames((prev) => ({ ...prev, [oldName]: nextName }));
  };

  const handleRemoveCategory = (cat: string) => {
    if (categoriesDraft.length <= 1) return;
    setCategoriesDraft((prev) => prev.filter((c) => c !== cat));
  };

  const handleAddPetType = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newPetTypeInput.trim();
    if (!clean || petTypesDraft.some((p) => p.toLowerCase() === clean.toLowerCase())) {
      return;
    }
    setPetTypesDraft((prev) => [...prev, clean]);
    setNewPetTypeInput('');
  };

  const handleRemovePetType = (pet: string) => {
    if (petTypesDraft.length <= 1) return;
    setPetTypesDraft((prev) => prev.filter((p) => p !== pet));
  };

  const systemLogs = storeState.systemLogs ?? [];
  const filteredLogs = systemLogs.filter((entry) => {
    const q = logSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      entry.action.toLowerCase().includes(q) ||
      entry.details.toLowerCase().includes(q) ||
      entry.actor.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
            <Sliders className="w-4 h-4" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-black leading-tight">
              POS Maintain Studio
            </h1>
            <p className="text-xs text-slate-600">
              Edit POS names, texts, icons, colors, navigation, categories, pet types &amp; inspect system logs
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleResetDefaults()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-black hover:bg-slate-100 disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Default
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveAll()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-blue-700 disabled:opacity-50 shadow-xs"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </div>

      {statusMsg && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-2.5 text-xs font-bold ${
            statusMsg.type === 'success'
              ? 'border-blue-200 bg-blue-50 text-black'
              : 'border-red-300 bg-red-50 text-red-900'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Section Tabs */}
      <div
        className="flex items-center gap-1.5 overflow-x-auto flex-nowrap p-1.5 rounded-2xl border border-slate-200 bg-white shadow-xs"
        role="tablist"
        aria-label="Maintain editor sections"
      >
        {(
          [
            { id: 'branding', label: 'Branding & Texts', icon: LayoutTemplate },
            { id: 'navigation', label: 'Menu Icons & Colors', icon: Palette },
            { id: 'catalog', label: 'Categories & Pet Types', icon: Tags },
            { id: 'logs', label: `System Logs (${systemLogs.length}/100)`, icon: History },
            { id: 'database', label: 'Database & Reset', icon: ShieldAlert },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSection(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-700 hover:bg-slate-100 hover:text-black'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* 1. Branding & Texts */}
      {section === 'branding' && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="mnt-brand-name"
                className="block text-xs font-bold text-slate-800 mb-1"
              >
                POS Header Brand Name
              </label>
              <input
                id="mnt-brand-name"
                type="text"
                value={layoutDraft.posBrandName}
                onChange={(e) =>
                  setLayoutDraft((prev) => ({ ...prev, posBrandName: e.target.value }))
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-black focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="mnt-receipt-name"
                className="block text-xs font-bold text-slate-800 mb-1"
              >
                Receipt Shop Name
              </label>
              <input
                id="mnt-receipt-name"
                type="text"
                value={layoutDraft.receiptShopName}
                onChange={(e) =>
                  setLayoutDraft((prev) => ({
                    ...prev,
                    receiptShopName: e.target.value,
                  }))
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-black focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="mnt-store-phone"
                className="block text-xs font-bold text-slate-800 mb-1"
              >
                Receipt Phone Number
              </label>
              <input
                id="mnt-store-phone"
                type="text"
                value={storePhoneDraft}
                onChange={(e) => setStorePhoneDraft(e.target.value)}
                placeholder="Optional phone on receipt"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-black focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="mnt-store-addr"
                className="block text-xs font-bold text-slate-800 mb-1"
              >
                Receipt Address / Subtitle
              </label>
              <input
                id="mnt-store-addr"
                type="text"
                value={storeAddressDraft}
                onChange={(e) => setStoreAddressDraft(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-black focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="mnt-cust-title"
                className="block text-xs font-bold text-slate-800 mb-1"
              >
                Customer Screen Title
              </label>
              <input
                id="mnt-cust-title"
                type="text"
                value={layoutDraft.customerWelcomeTitle}
                onChange={(e) =>
                  setLayoutDraft((prev) => ({
                    ...prev,
                    customerWelcomeTitle: e.target.value,
                  }))
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-black focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="mnt-cust-sub"
                className="block text-xs font-bold text-slate-800 mb-1"
              >
                Customer Screen Subtitle
              </label>
              <input
                id="mnt-cust-sub"
                type="text"
                value={layoutDraft.customerWelcomeSubtitle}
                onChange={(e) =>
                  setLayoutDraft((prev) => ({
                    ...prev,
                    customerWelcomeSubtitle: e.target.value,
                  }))
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-black focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="mnt-search-ph"
                className="block text-xs font-bold text-slate-800 mb-1"
              >
                POS Search Placeholder
              </label>
              <input
                id="mnt-search-ph"
                type="text"
                value={layoutDraft.searchPlaceholder}
                onChange={(e) =>
                  setLayoutDraft((prev) => ({
                    ...prev,
                    searchPlaceholder: e.target.value,
                  }))
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-black focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="mnt-cashier-lbl"
                className="block text-xs font-bold text-slate-800 mb-1"
              >
                Invoice Cashier Label
              </label>
              <input
                id="mnt-cashier-lbl"
                type="text"
                value={layoutDraft.invoiceCashierLabel}
                onChange={(e) =>
                  setLayoutDraft((prev) => ({
                    ...prev,
                    invoiceCashierLabel: e.target.value,
                  }))
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-black focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="mnt-close-btn"
                className="block text-xs font-bold text-slate-800 mb-1"
              >
                Close Sale Button Text
              </label>
              <input
                id="mnt-close-btn"
                type="text"
                value={layoutDraft.closeSaleButtonText}
                onChange={(e) =>
                  setLayoutDraft((prev) => ({
                    ...prev,
                    closeSaleButtonText: e.target.value,
                  }))
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-black focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="mnt-qr-lbl"
                className="block text-xs font-bold text-slate-800 mb-1"
              >
                Customer QR Label
              </label>
              <input
                id="mnt-qr-lbl"
                type="text"
                value={layoutDraft.lankaQrLabel}
                onChange={(e) =>
                  setLayoutDraft((prev) => ({
                    ...prev,
                    lankaQrLabel: e.target.value,
                  }))
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-black focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="mnt-accent"
                className="block text-xs font-bold text-slate-800 mb-1"
              >
                Theme Accent Color
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="mnt-accent"
                  type="color"
                  value={layoutDraft.accentColor}
                  onChange={(e) =>
                    setLayoutDraft((prev) => ({
                      ...prev,
                      accentColor: e.target.value,
                    }))
                  }
                  className="h-9 w-12 rounded-lg border border-slate-300 bg-white cursor-pointer"
                />
                <div className="flex flex-wrap gap-1.5">
                  {COLOR_PRESETS.map((c) => (
                    <button
                      key={c.value}
                      type="button"
                      title={c.label}
                      aria-label={`Set accent color ${c.label}`}
                      onClick={() =>
                        setLayoutDraft((prev) => ({ ...prev, accentColor: c.value }))
                      }
                      style={{ backgroundColor: c.value }}
                      className={`h-6 w-6 rounded-md border ${
                        layoutDraft.accentColor.toLowerCase() === c.value
                          ? 'ring-2 ring-offset-1 ring-black border-white'
                          : 'border-slate-300'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 2. Navigation Tabs */}
      {section === 'navigation' && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-black">
              Header Menu Order, Labels, Icons &amp; Colors
            </h2>
            <button
              type="button"
              onClick={() =>
                setLayoutDraft((prev) => ({
                  ...prev,
                  navTabs: createDefaultNavTabs(),
                }))
              }
              className="text-xs font-bold text-blue-600 hover:text-blue-700"
            >
              Reset Tabs
            </button>
          </div>

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {layoutDraft.navTabs.map((tab, idx) => {
              const lockVisible = tab.id === 'pos' || tab.id === 'maintain';
              return (
                <div
                  key={tab.id}
                  className="p-3 bg-white flex flex-wrap items-center gap-3 justify-between"
                >
                  <div className="flex items-center gap-2 min-w-[140px]">
                    <div className="flex flex-col gap-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveNavTab(idx, -1)}
                        aria-label={`Move ${tab.label} up`}
                        className="rounded p-0.5 border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-30"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === layoutDraft.navTabs.length - 1}
                        onClick={() => moveNavTab(idx, 1)}
                        aria-label={`Move ${tab.label} down`}
                        className="rounded p-0.5 border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-30"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>
                    <span className="font-mono text-xs font-bold uppercase text-slate-500 w-20">
                      {tab.id}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 flex-1">
                    <input
                      type="text"
                      value={tab.label}
                      aria-label={`Label for ${tab.id}`}
                      onChange={(e) => updateNavTab(idx, { label: e.target.value })}
                      className="w-36 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-black focus:border-blue-600 focus:outline-none"
                    />

                    <select
                      value={tab.icon}
                      aria-label={`Icon for ${tab.id}`}
                      onChange={(e) => updateNavTab(idx, { icon: e.target.value })}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-black focus:border-blue-600 focus:outline-none"
                    >
                      {ICON_OPTIONS.map((ic) => (
                        <option key={ic} value={ic}>
                          {ic}
                        </option>
                      ))}
                    </select>

                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        aria-label={`Color for ${tab.id}`}
                        value={tab.color}
                        onChange={(e) => updateNavTab(idx, { color: e.target.value })}
                        className="h-7 w-9 rounded border border-slate-300 bg-white cursor-pointer"
                      />
                    </div>

                    <button
                      type="button"
                      disabled={lockVisible}
                      onClick={() => updateNavTab(idx, { visible: !tab.visible })}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold border ${
                        tab.visible
                          ? 'border-blue-200 bg-blue-50 text-blue-700'
                          : 'border-slate-300 bg-slate-100 text-slate-600'
                      } disabled:opacity-60`}
                    >
                      {tab.visible ? (
                        <>
                          <Eye className="w-3.5 h-3.5" />
                          Visible
                        </>
                      ) : (
                        <>
                          <EyeOff className="w-3.5 h-3.5" />
                          Hidden
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. Categories & Pet Types */}
      {section === 'catalog' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Item Categories */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
            <h2 className="text-sm font-bold text-black">
              Item Categories ({categoriesDraft.length})
            </h2>
            <form onSubmit={handleAddCategory} className="flex gap-2">
              <input
                type="text"
                value={newCategoryInput}
                onChange={(e) => setNewCategoryInput(e.target.value)}
                placeholder="New category name (e.g. BIRD FOOD)"
                aria-label="New category name"
                className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-black placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-blue-700"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </form>

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {categoriesDraft.map((cat, idx) => {
                const countInUse = storeState.products.filter(
                  (p) => p.category === cat,
                ).length;
                const isEditing = editingCategoryIdx === idx;
                return (
                  <div
                    key={`${cat}-${idx}`}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs bg-white"
                  >
                    {isEditing ? (
                      <div className="flex items-center gap-1.5 flex-1">
                        <input
                          type="text"
                          autoFocus
                          value={editingCategoryText}
                          onChange={(e) => setEditingCategoryText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleCommitRenameCategory(idx);
                            } else if (e.key === 'Escape') {
                              setEditingCategoryIdx(null);
                            }
                          }}
                          className="flex-1 rounded-lg border border-blue-500 bg-white px-2 py-1 text-xs font-bold text-black focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleCommitRenameCategory(idx)}
                          aria-label="Apply rename"
                          className="rounded-lg bg-blue-600 p-1.5 text-white hover:bg-blue-700"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="min-w-0 flex-1">
                        <span className="font-bold text-black">{cat}</span>{' '}
                        <span className="font-mono text-[11px] text-slate-500">
                          ({countInUse} items)
                        </span>
                      </div>
                    )}

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCategoryIdx(idx);
                          setEditingCategoryText(cat);
                        }}
                        aria-label={`Rename ${cat}`}
                        className="rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-black hover:border-blue-500"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={categoriesDraft.length <= 1}
                        onClick={() => handleRemoveCategory(cat)}
                        aria-label={`Remove ${cat}`}
                        className="rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-700 hover:bg-red-600 hover:text-white disabled:opacity-40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="text-[11px] text-slate-500">
              Click <strong>Save Changes</strong> at the top after adding, renaming, or removing categories.
            </p>
          </section>

          {/* Pet Types */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
            <h2 className="text-sm font-bold text-black">
              Pet Types ({petTypesDraft.length})
            </h2>
            <form onSubmit={handleAddPetType} className="flex gap-2">
              <input
                type="text"
                value={newPetTypeInput}
                onChange={(e) => setNewPetTypeInput(e.target.value)}
                placeholder="New pet type (e.g. Bird, Fish, Rabbit)"
                aria-label="New pet type"
                className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-black placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-blue-700"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </form>

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {petTypesDraft.map((pet, idx) => {
                const countInUse = storeState.products.filter(
                  (p) => p.petType === pet,
                ).length;
                return (
                  <div
                    key={`${pet}-${idx}`}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs bg-white"
                  >
                    <div>
                      <span className="font-bold text-black">{pet}</span>{' '}
                      <span className="font-mono text-[11px] text-slate-500">
                        ({countInUse} items)
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={petTypesDraft.length <= 1}
                      onClick={() => handleRemovePetType(pet)}
                      aria-label={`Remove ${pet}`}
                      className="rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-700 hover:bg-red-600 hover:text-white disabled:opacity-40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* 4. System Change Logs (Last 100 edits, excluding invoices) */}
      {section === 'logs' && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-black">
                System Change Logs (Last 100 Edits)
              </h2>
              <p className="text-[11px] text-slate-600">
                Records inventory edits, stock adjustments, deletions, layout changes, and database resets (excludes invoices).
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Search logs..."
                aria-label="Search system logs"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-black placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 overflow-hidden">
            {filteredLogs.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs text-slate-500">
                No system changes recorded yet.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 font-bold text-slate-800">
                    <tr>
                      <th className="py-2.5 px-3">Date &amp; Time</th>
                      <th className="py-2.5 px-3">User</th>
                      <th className="py-2.5 px-3">Action</th>
                      <th className="py-2.5 px-3">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="py-2 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap tabular-nums">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                        <td className="py-2 px-3 font-bold text-black whitespace-nowrap">
                          {log.actor}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <span className="inline-flex rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-black">
                            {log.action}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-slate-800">{log.details}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {/* 5. Database & Format Controls */}
      {section === 'database' && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <h2 className="text-sm font-bold text-black">
            Master POS Database &amp; Sales Maintenance
          </h2>
          <p className="text-xs text-slate-600">
            Formatting the Master POS Database or clearing all sales requires your admin password and automatically downloads a complete Master Backup (.json) first.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => void exportMasterBackupFile(storeState, theme)}
              className="flex flex-col items-start gap-1.5 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-left hover:border-blue-500 transition-colors"
            >
              <Database className="w-5 h-5 text-blue-600" />
              <span className="text-sm font-extrabold text-black">
                Export Master File
              </span>
              <span className="text-xs text-slate-600">
                Download complete JSON backup with photos, invoices &amp; layout.
              </span>
            </button>

            <button
              type="button"
              onClick={() => onRequestAdminAction('clear-sales')}
              className="flex flex-col items-start gap-1.5 rounded-2xl border border-amber-300 bg-amber-50/70 p-4 text-left hover:border-amber-500 transition-colors"
            >
              <Trash2 className="w-5 h-5 text-amber-700" />
              <span className="text-sm font-extrabold text-black">
                Clear All Sales
              </span>
              <span className="text-xs text-amber-900">
                Auto-backup Master File, then clear recorded sales history.
              </span>
            </button>

            <button
              type="button"
              onClick={() => onRequestAdminAction('format')}
              className="flex flex-col items-start gap-1.5 rounded-2xl border border-red-300 bg-red-50/70 p-4 text-left hover:border-red-500 transition-colors"
            >
              <ShieldAlert className="w-5 h-5 text-red-600" />
              <span className="text-sm font-extrabold text-red-700">
                Format Master Database
              </span>
              <span className="text-xs text-red-800">
                Auto-backup Master File, then wipe products, sales &amp; stock logs.
              </span>
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
