import { useState, useEffect, useRef } from 'react';
import api from '../services/api';
import ConfirmModal from '../components/ConfirmModal';
import { toast } from 'react-hot-toast';
import { Plus, Utensils, Tag, IndianRupee, Layers, ListChecks, Trash2, Edit2, X, Check, Save, Search, UploadCloud, ChevronDown, ChevronUp, Pin } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { enrichItemsWithMarathiNames, enrichCategoriesWithMarathiNames } from '../db/localDb';

const MenuManagement = () => {
  const { language, menuLanguage, t, getCategoryDisplayName } = useLanguage();
  const showMarathi = language === 'mr' || menuLanguage === 'mr';
  const [categories, setCategories] = useState([]);
  const [items, setItems] = useState([]);
  const [newCatName, setNewCatName] = useState('');
  const [newCatMarathiName, setNewCatMarathiName] = useState('');
  const fileInputRef = useRef(null);
  
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [editingCatId, setEditingCatId] = useState(null);
  const [editCatName, setEditCatName] = useState('');
  const [editCatMarathiName, setEditCatMarathiName] = useState('');

  const [editingItemId, setEditingItemId] = useState(null);
  const [editItemData, setEditItemData] = useState({});
  const [isGroupsCardExpanded, setIsGroupsCardExpanded] = useState(false);
  const [expandedGroupIds, setExpandedGroupIds] = useState([]);

  const toggleGroupExpand = (catId) => {
    setExpandedGroupIds(prev => 
      prev.includes(catId) ? prev.filter(id => id !== catId) : [...prev, catId]
    );
  };

  const [newItem, setNewItem] = useState({
    name: '',
    marathi_name: '',
    price: '',
    category_id: '',
    description: '',
    item_number: ''
  });

  const [searchTerm, setSearchTerm] = useState('');
  const [confirmModal, setConfirmModal] = useState({ isOpen: false, title: '', message: '', onConfirm: () => {} });

  useEffect(() => {
    // App or Menu language change re-fetches
    fetchData(currentPage, searchTerm);
  }, [language, menuLanguage]);

  const fetchData = async (page = 1, search = '') => {
    try {
      const [catRes, itemsRes] = await Promise.all([
        api.get('/menu/categories'),
        api.get(`/menu/items?page=${page}&limit=10&search=${encodeURIComponent(search)}`)
      ]);
      setCategories(await enrichCategoriesWithMarathiNames(Array.isArray(catRes.data) ? catRes.data : []));
      const itemsData = itemsRes.data;
      if (Array.isArray(itemsData)) {
        setItems(await enrichItemsWithMarathiNames(itemsData));
        setTotalPages(Math.ceil(itemsData.length / 10) || 1);
        setCurrentPage(page);
      } else if (itemsData && typeof itemsData === 'object') {
        setItems(await enrichItemsWithMarathiNames(itemsData.items || []));
        setTotalPages(itemsData.totalPages || 1);
        setCurrentPage(itemsData.currentPage || page);
      } else {
        setItems([]);
        setTotalPages(1);
      }
    } catch (err) {
      console.error('Menu load error:', err);
      toast.error('Failed to load menu');
    }
  };

  useEffect(() => {
    fetchData(currentPage, searchTerm);
  }, [currentPage, searchTerm]);

  const handleFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = '';

    const reader = new FileReader();
    reader.onload = async (event) => {
      const text = event.target.result;
      const lines = text.split(/\r?\n/);
      const importedItems = [];
      
      let catIdx = -1, nameIdx = -1, priceIdx = -1, marathiNameIdx = -1, marathiCatIdx = -1, itemNumIdx = -1;
      
      let startIdx = 0;
      if (lines.length > 0 && (lines[0].toLowerCase().includes('category') || lines[0].toLowerCase().includes('price') || lines[0].toLowerCase().includes('name'))) {
        startIdx = 1;
        const headerLine = lines[0].toLowerCase();
        const delimiter = headerLine.includes('\t') ? '\t' : headerLine.includes(';') ? ';' : ',';
        const headers = headerLine.split(delimiter).map(h => h.trim().replace(/^["']|["']$/g, ''));
        
        catIdx = headers.indexOf('category');
        nameIdx = headers.indexOf('name');
        priceIdx = headers.indexOf('price');
        marathiNameIdx = headers.indexOf('marathi_name');
        if (marathiNameIdx === -1) marathiNameIdx = headers.indexOf('marathi name');
        marathiCatIdx = headers.indexOf('marathi_category');
        if (marathiCatIdx === -1) marathiCatIdx = headers.indexOf('marathi category');
        itemNumIdx = headers.indexOf('item_number');
        if (itemNumIdx === -1) itemNumIdx = headers.indexOf('item number');
        if (itemNumIdx === -1) itemNumIdx = headers.indexOf('item_no');
        if (itemNumIdx === -1) itemNumIdx = headers.indexOf('item no');
      }

      if (catIdx === -1) catIdx = 0;
      if (nameIdx === -1) nameIdx = 1;
      if (priceIdx === -1) priceIdx = 2;
      if (marathiNameIdx === -1) marathiNameIdx = 3;

      for (let i = startIdx; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;
        
        const delimiter = line.includes('\t') ? '\t' : line.includes(';') ? ';' : ',';
        const parts = line.split(delimiter).map(p => p.trim().replace(/^["']|["']$/g, ''));
        
        const category = parts[catIdx];
        const name = parts[nameIdx];
        const price = parseFloat(parts[priceIdx]);
        const marathi_name = parts[marathiNameIdx] || '';
        const marathi_category = marathiCatIdx !== -1 ? (parts[marathiCatIdx] || '') : '';
        const item_number = itemNumIdx !== -1 && parts[itemNumIdx] ? parseInt(parts[itemNumIdx], 10) : '';
        
        if (category && name && !isNaN(price)) {
          importedItems.push({ category, name, price, marathi_name, marathi_category, ...(item_number > 0 ? { item_number } : {}) });
        }
      }

      if (importedItems.length === 0) {
        toast.error('No valid menu items found in CSV file');
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }

      const loadingToast = toast.loading(`Importing ${importedItems.length} items into menu...`);
      try {
        const res = await api.post('/menu/items/bulk', { items: importedItems });
        toast.success(res.data.message || `Successfully imported ${importedItems.length} menu items!`, { id: loadingToast });
        fetchData(1, '');
        setCurrentPage(1);
      } catch (err) {
        toast.error('Failed to import menu CSV', { id: loadingToast });
      }
      
      if (fileInputRef.current) fileInputRef.current.value = '';
    };
    reader.readAsText(file);
  };

  const addCategory = async (e) => {
    e.preventDefault();
    try {
      await api.post('/menu/categories', { name: newCatName, marathi_name: newCatMarathiName });
      setNewCatName('');
      setNewCatMarathiName('');
      fetchData(currentPage, searchTerm);
      toast.success('Category successfully added!');
    } catch (err) {
      toast.error('Could not add category');
    }
  };

  const deleteCategory = (id) => {
    setConfirmModal({
      isOpen: true,
      title: 'Delete Category?',
      message: 'This will permanently delete this category and all its menu items. This action cannot be undone.',
      onConfirm: async () => {
        try {
          const res = await api.delete(`/menu/categories/${id}`);
          fetchData(currentPage, searchTerm);
          toast.success(res.data?.message || 'Category deleted');
          setConfirmModal(prev => ({ ...prev, isOpen: false }));
        } catch (err) {
          if (err?.isDeleteCancelled) {
            setConfirmModal(prev => ({ ...prev, isOpen: false }));
            return;
          }
          toast.error(err.response?.data?.message || 'Delete failed');
        }
      }
    });
  };

  const saveCategoryUpdate = async (id) => {
    try {
      await api.put(`/menu/categories/${id}`, { name: editCatName, marathi_name: editCatMarathiName });
      setEditingCatId(null);
      fetchData(currentPage, searchTerm);
      toast.success('Category updated');
    } catch (err) {
      toast.error('Update failed');
    }
  };

  const addItem = async (e) => {
    e.preventDefault();
    if (!newItem.category_id) return toast.error('Please assign a category');
    try {
      await api.post('/menu/items', newItem);
      setNewItem({ name: '', marathi_name: '', price: '', category_id: '', description: '', item_number: '' });
      fetchData(1, '');
      setCurrentPage(1);
      setSearchTerm('');
      toast.success(`Menu item added!`);
    } catch (err) {
      toast.error('Could not create item');
    }
  };

  const deleteItem = (id) => {
    setConfirmModal({
      isOpen: true,
      title: 'Delete Item?',
      message: 'Are you sure you want to remove this item from your active menu?',
      onConfirm: async () => {
        try {
          const res = await api.delete(`/menu/items/${id}`);
          fetchData(currentPage, searchTerm);
          toast.success(res.data?.message || 'Item deleted');
          setConfirmModal(prev => ({ ...prev, isOpen: false }));
        } catch (err) {
          if (err?.isDeleteCancelled) {
            setConfirmModal(prev => ({ ...prev, isOpen: false }));
            return;
          }
          toast.error(err.response?.data?.message || 'Delete failed');
        }
      }
    });
  };

  const togglePinItem = async (item) => {
    try {
      const res = await api.put(`/menu/items/${item.id}/pin`);
      const newPinned = Boolean(res.data?.is_pinned);
      setItems(prev => prev.map(i => i.id === item.id ? { ...i, is_pinned: newPinned } : i));
      fetchData(currentPage, searchTerm);
      toast.success(newPinned ? `Pinned ${item.name} to top!` : `Unpinned ${item.name}`);
    } catch (err) {
      console.error('Toggle pin error:', err);
      toast.error(err.response?.data?.message || 'Failed to toggle pin status');
    }
  };

  const startEditItem = (item) => {
    setEditingItemId(item.id);
    setEditItemData(item);
  };

  const saveItemUpdate = async (id) => {
    try {
      await api.put(`/menu/items/${id}`, editItemData);
      setEditingItemId(null);
      fetchData(currentPage, searchTerm);
      toast.success('Item details updated');
    } catch (err) {
      toast.error('Update failed');
    }
  };

  const deleteAllMenu = () => {
    setConfirmModal({
      isOpen: true,
      title: `Delete Entire Menu?`,
      message: `This will permanently delete all menu items. Active tables will lose item references. This action is irreversible!`,
      onConfirm: async () => {
        const loadingToast = toast.loading(`Deleting menu items...`);
        try {
          await api.delete(`/menu/purge-all`);
          fetchData(1, '');
          setCurrentPage(1);
          setSearchTerm('');
          toast.success(`Menu items successfully deleted`, { id: loadingToast });
          setConfirmModal(prev => ({ ...prev, isOpen: false }));
        } catch (err) {
          toast.dismiss(loadingToast);
          if (err?.isDeleteCancelled) {
            setConfirmModal(prev => ({ ...prev, isOpen: false }));
            return;
          }
          toast.error(err.response?.data?.message || 'Delete failed', { id: loadingToast });
        }
      }
    });
  };

  const renderPagination = (activeColor = '#38bdf8') => {
    const getPages = () => {
      const pages = [];
      if (totalPages <= 7) {
        for (let i = 1; i <= totalPages; i++) pages.push(i);
        return pages;
      }
      pages.push(1);
      if (currentPage > 4) pages.push('...');
      const start = Math.max(2, currentPage - 1);
      const end = Math.min(totalPages - 1, currentPage + 1);
      for (let i = start; i <= end; i++) pages.push(i);
      if (currentPage < totalPages - 3) pages.push('...');
      pages.push(totalPages);
      return pages;
    };
    const btnBase = { height: '40px', minWidth: '40px', borderRadius: '10px', border: 'none', cursor: 'pointer', fontWeight: 800, fontSize: '13px', transition: 'all 0.15s' };
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '6px', marginTop: '24px', flexWrap: 'wrap' }}>
        <button
          disabled={currentPage === 1}
          onClick={() => setCurrentPage(currentPage - 1)}
          style={{ ...btnBase, padding: '0 14px', backgroundColor: currentPage === 1 ? 'rgba(255,255,255,0.03)' : 'var(--bg-border)', color: currentPage === 1 ? 'var(--text-muted)' : 'var(--text-secondary)', cursor: currentPage === 1 ? 'default' : 'pointer' }}
        >&#8249; {t('prev', 'Prev')}</button>
        {getPages().map((p, i) =>
          p === '...' ? (
            <span key={`ellipsis-${i}`} style={{ color: 'var(--text-muted)', fontWeight: 800, padding: '0 4px' }}>...</span>
          ) : (
            <button
              key={p}
              onClick={() => setCurrentPage(p)}
              style={{ ...btnBase, backgroundColor: currentPage === p ? activeColor : 'var(--bg-border)', color: currentPage === p ? 'white' : 'var(--text-secondary)', boxShadow: currentPage === p ? `0 4px 12px ${activeColor}55` : 'none' }}
            >{p}</button>
          )
        )}
        <button
          disabled={currentPage === totalPages}
          onClick={() => setCurrentPage(currentPage + 1)}
          style={{ ...btnBase, padding: '0 14px', backgroundColor: currentPage === totalPages ? 'rgba(255,255,255,0.03)' : 'var(--bg-border)', color: currentPage === totalPages ? 'var(--text-muted)' : 'var(--text-secondary)', cursor: currentPage === totalPages ? 'default' : 'pointer' }}
        >{t('next', 'Next')} &#8250;</button>
      </div>
    );
  };

  return (
    <div className="menu-mgmt-root" style={{ width: '100%', maxWidth: '1400px', display: 'flex', flexDirection: 'column', gap: '24px', boxSizing: 'border-box', overflowX: 'hidden' }}>
      <style>{`
        .menu-mgmt-root *, .menu-mgmt-root *::before, .menu-mgmt-root *::after {
          box-sizing: border-box;
        }
        .menu-mgmt-col {
          min-width: 0;
          max-width: 100%;
        }
        .menu-mgmt-cat-card {
          background-color: var(--bg-card);
          border-radius: 32px;
          padding: 24px 32px;
          border: 1px solid var(--border-rgba-05);
          max-width: 100%;
        }
        .menu-mgmt-live-card {
          background-color: var(--bg-card);
          border-radius: 32px;
          padding: 40px;
          border: 1px solid var(--border-rgba-05);
          max-width: 100%;
        }
        .menu-mgmt-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          flex-wrap: wrap;
          margin-bottom: 32px;
        }
        .menu-mgmt-actions {
          display: flex;
          flex-direction: column;
          gap: 8px;
          align-items: flex-end;
        }
        .menu-mgmt-action-btn {
          width: 210px;
          max-width: 100%;
          justify-content: center;
        }
        .menu-mgmt-cat-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          flex-wrap: wrap;
          cursor: pointer;
          user-select: none;
        }
        @media (max-width: 768px) {
          .menu-mgmt-cat-card,
          .menu-mgmt-live-card {
            padding: 16px !important;
            border-radius: 20px !important;
          }
          .menu-mgmt-header {
            margin-bottom: 20px !important;
            gap: 12px !important;
          }
          .menu-mgmt-actions {
            width: 100% !important;
            flex-direction: row !important;
            flex-wrap: wrap !important;
            align-items: stretch !important;
          }
          .menu-mgmt-action-btn {
            width: auto !important;
            flex: 1 1 140px !important;
            padding: 10px 12px !important;
            font-size: 12px !important;
          }
          .menu-mgmt-expand-btn {
            padding: 6px 10px !important;
            font-size: 12px !important;
            margin-left: auto;
          }
          .menu-mgmt-form {
            gap: 14px !important;
          }
          .menu-mgmt-item-card {
            padding: 14px !important;
            gap: 12px !important;
          }
          .menu-mgmt-item-meta {
            padding: 0 !important;
            min-width: 100% !important;
          }
          .menu-mgmt-item-price-actions {
            width: 100% !important;
            justify-content: space-between !important;
            gap: 12px !important;
          }
          .menu-mgmt-item-actions {
            border-left: none !important;
            padding-left: 0 !important;
          }
        }
      `}</style>

      <div className="responsive-grid-12" style={{ width: '100%' }}>
      
      {/* Category Management Column */}
      <div className="menu-mgmt-col" style={{ gridColumn: 'span 4', display: 'flex', flexDirection: 'column', gap: '32px' }}>
        <div className="menu-mgmt-cat-card">
          {/* Collapsible Header */}
          <div 
            className="menu-mgmt-cat-header"
            onClick={() => setIsGroupsCardExpanded(!isGroupsCardExpanded)}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: '1 1 160px' }}>
              <div style={{ width: '40px', height: '40px', flexShrink: 0, backgroundColor: 'rgba(99, 102, 241, 0.1)', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                 <Layers size={20} style={{ color: '#818cf8', margin: 'auto' }} />
              </div>
              <div style={{ minWidth: 0 }}>
                <h2 style={{fontSize: '17px', fontWeight: 900, color: 'var(--text-primary)', margin: 0, wordBreak: 'break-word'}}>{t('menu_groups', 'Groups & Categories')}</h2>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 700 }}>
                  {categories.length} {t('category_name', 'Categories')}
                </span>
              </div>
            </div>
            <div className="menu-mgmt-expand-btn" style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 12px', borderRadius: '12px', backgroundColor: 'var(--bg-base)', border: '1px solid var(--bg-border)', color: '#818cf8', fontWeight: 800, fontSize: '13px', whiteSpace: 'nowrap', flexShrink: 0 }}>
              {isGroupsCardExpanded ? t('collapse', 'Collapse') : t('expand_manage', 'Expand & Manage')}
              {isGroupsCardExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </div>
          </div>

          {/* Expanded Content */}
          {isGroupsCardExpanded && (
            <div style={{ marginTop: '24px', display: 'flex', flexDirection: 'column', gap: '24px' }}>
              <form onSubmit={addCategory} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <label style={{ fontSize: '11px', fontWeight: 900, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>{t('category_name', 'New Category Title')} (English)</label>
                  <div style={{ position: 'relative' }}>
                    <Tag style={{ position: 'absolute', top: '14px', left: '16px', color: 'var(--text-muted)' }} size={16} />
                    <input
                      type="text"
                      placeholder={t('category_name', 'Category Title...')}
                      style={{width: '100%', backgroundColor: 'var(--bg-base)', border: '2px solid var(--bg-border)', color: 'var(--text-primary)', padding: '12px 16px 12px 40px', borderRadius: '14px', outline: 'none', fontSize: '14px', fontWeight: 600 }}
                      value={newCatName}
                      onChange={(e) => setNewCatName(e.target.value)}
                      required
                    />
                  </div>
                </div>
                {showMarathi && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <label style={{ fontSize: '11px', fontWeight: 900, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Marathi Category Title</label>
                    <div style={{ position: 'relative' }}>
                      <Tag style={{ position: 'absolute', top: '14px', left: '16px', color: 'var(--text-muted)' }} size={16} />
                      <input
                        type="text"
                        placeholder="मराठी नाव..."
                        style={{width: '100%', backgroundColor: 'var(--bg-base)', border: '2px solid var(--bg-border)', color: 'var(--text-primary)', padding: '12px 16px 12px 40px', borderRadius: '14px', outline: 'none', fontSize: '14px', fontWeight: 600 }}
                        value={newCatMarathiName}
                        onChange={(e) => setNewCatMarathiName(e.target.value)}
                      />
                    </div>
                  </div>
                )}
                <button type="submit" style={{width: '100%', backgroundColor: '#6366f1', color: '#ffffff', border: 'none', padding: '14px', borderRadius: '14px', fontSize: '14px', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
                  <Plus size={18} strokeWidth={3} /> {t('add_category', 'Add Category')}
                </button>
              </form>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <h3 style={{ fontSize: '10px', fontWeight: 950, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.2em', borderBottom: '1px solid var(--bg-border)', paddingBottom: '8px', margin: 0 }}>{t('menu_groups', 'Category Groups')}</h3>
                {(categories || []).map(cat => {
                  return (
                    <div key={cat.id} style={{ backgroundColor: 'var(--bg-base)', border: '1px solid var(--bg-border)', borderRadius: '16px', padding: '12px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                        <Tag size={16} style={{ color: '#818cf8', flexShrink: 0 }} />
                        {editingCatId === cat.id ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0, width: '100%' }}>
                            <input
                              autoFocus
                              value={editCatName}
                              onChange={(e) => setEditCatName(e.target.value)}
                              placeholder="English"
                              style={{ width: '100%', background: 'var(--bg-card)', border: '1px solid #38bdf8', outline: 'none', color: '#38bdf8', fontWeight: 900, textTransform: 'uppercase', padding: '4px 8px', borderRadius: '6px', fontSize: '13px' }}
                            />
                            {showMarathi && (
                              <input
                                value={editCatMarathiName}
                                onChange={(e) => setEditCatMarathiName(e.target.value)}
                                placeholder="Marathi"
                                onKeyDown={(e) => e.key === 'Enter' && saveCategoryUpdate(cat.id)}
                                style={{ width: '100%', background: 'var(--bg-card)', border: '1px solid #10b981', outline: 'none', color: '#10b981', fontWeight: 900, padding: '4px 8px', borderRadius: '6px', fontSize: '13px' }}
                              />
                            )}
                          </div>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                            <span style={{ textTransform: 'uppercase', fontWeight: 800, fontSize: '14px', color: 'var(--text-primary)', wordBreak: 'break-word' }}>
                              {menuLanguage === 'mr' ? getCategoryDisplayName(cat) : cat.name}
                            </span>
                            {showMarathi && (menuLanguage === 'mr' ? (cat.marathi_name && cat.name !== cat.marathi_name && cat.name) : cat.marathi_name) && (
                              <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
                                {menuLanguage === 'mr' ? cat.name : cat.marathi_name}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        {editingCatId === cat.id ? (
                          <button onClick={() => saveCategoryUpdate(cat.id)} style={{ color: '#10b981', background: 'rgba(16, 185, 129, 0.1)', border: '1px solid rgba(16, 185, 129, 0.2)', cursor: 'pointer', padding: '10px', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Check size={18} strokeWidth={3} /></button>
                        ) : (
                          <button onClick={() => { setEditingCatId(cat.id); setEditCatName(cat.name); setEditCatMarathiName(cat.marathi_name || ''); }} style={{ color: 'var(--text-primary)', background: 'var(--bg-card)', border: '1px solid var(--border-color)', cursor: 'pointer', padding: '10px', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Edit2 size={18} /></button>
                        )}
                        <button onClick={() => deleteCategory(cat.id)} style={{ color: '#f43f5e', background: 'rgba(244, 63, 94, 0.1)', border: '1px solid rgba(244, 63, 94, 0.2)', cursor: 'pointer', padding: '10px', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Trash2 size={18} /></button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Item Management Column */}
      <div className="menu-mgmt-col" style={{ gridColumn: 'span 8', display: 'flex', flexDirection: 'column', gap: '32px' }}>
        <div className="menu-mgmt-live-card">
          <div className="menu-mgmt-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
              <div style={{ width: '40px', height: '40px', flexShrink: 0, backgroundColor: 'rgba(16, 185, 129, 0.1)', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                 <Utensils size={20} style={{ color: '#10b981' }} />
              </div>
              <h2 style={{fontSize: '17px', fontWeight: 900, color: 'var(--text-primary)', margin: 0}}>{language === 'mr' ? t('create_marathi_menu', 'मराठी मेनू तयार करा') : t('add_to_live_menu', 'Add To Live Menu')}</h2>
            </div>
            <div className="menu-mgmt-actions">
              <label className="menu-mgmt-action-btn" style={{ backgroundColor: 'rgba(14, 165, 233, 0.1)', color: '#0ea5e9', border: '1px solid rgba(14, 165, 233, 0.2)', padding: '10px 16px', borderRadius: '12px', fontSize: '13px', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', transition: 'all 0.2s', margin: 0 }}>
                <UploadCloud size={18} style={{ flexShrink: 0 }} /> <span>{t('import_csv', 'Import Menu CSV')}</span>
                <input type="file" accept=".csv, text/csv, application/vnd.ms-excel, text/plain, text/comma-separated-values" style={{ display: 'none' }} onChange={handleFileUpload} />
              </label>
              <button onClick={deleteAllMenu} type="button" className="menu-mgmt-action-btn" style={{ backgroundColor: 'rgba(244, 63, 94, 0.1)', color: '#f43f5e', border: '1px solid rgba(244, 63, 94, 0.2)', padding: '10px 16px', borderRadius: '12px', fontSize: '13px', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', transition: 'all 0.2s' }}>
                <Trash2 size={18} style={{ flexShrink: 0 }} /> <span>{t('delete_menu', 'Delete Entire Menu')}</span>
              </button>
            </div>
          </div>

          <form onSubmit={addItem} style={{ gap: '24px', width: '100%' }} className="responsive-grid-12 menu-mgmt-form">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', gridColumn: 'span 2', minWidth: 0 }}>
              <label style={{ fontSize: '11px', fontWeight: 950, color: 'var(--text-muted)', textTransform: 'uppercase' }}>{t('item_no_auto', 'Item No. (Auto)')}</label>
              <input
                type="number"
                min="1"
                placeholder={t('auto_placeholder', 'Auto')}
                style={{width: '100%', backgroundColor: 'var(--bg-base)', border: '2px solid var(--bg-border)', color: '#38bdf8', padding: '14px 12px', borderRadius: '16px', outline: 'none', fontSize: '14px', fontWeight: 800, textAlign: 'center' }}
                value={newItem.item_number || ''}
                onChange={(e) => setNewItem({...newItem, item_number: e.target.value})}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', gridColumn: showMarathi ? 'span 4' : 'span 6', minWidth: 0 }}>
              <label style={{ fontSize: '11px', fontWeight: 950, color: 'var(--text-muted)', textTransform: 'uppercase' }}>{t('item_name', 'Dish Name')} (English)</label>
              <input
                type="text"
                style={{width: '100%', backgroundColor: 'var(--bg-base)', border: '2px solid var(--bg-border)', color: 'var(--text-primary)', padding: '14px 16px', borderRadius: '16px', outline: 'none', fontSize: '14px', fontWeight: 700 }}
                value={newItem.name}
                onChange={(e) => setNewItem({...newItem, name: e.target.value})}
                required
              />
            </div>
            {showMarathi && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', gridColumn: 'span 3', minWidth: 0 }}>
                <label style={{ fontSize: '11px', fontWeight: 950, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Marathi Name</label>
                <input
                  type="text"
                  style={{width: '100%', backgroundColor: 'var(--bg-base)', border: '2px solid var(--bg-border)', color: 'var(--text-primary)', padding: '14px 16px', borderRadius: '16px', outline: 'none', fontSize: '14px', fontWeight: 700 }}
                  value={newItem.marathi_name}
                  onChange={(e) => setNewItem({...newItem, marathi_name: e.target.value})}
                />
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', gridColumn: showMarathi ? 'span 3' : 'span 4', minWidth: 0 }}>
              <label style={{ fontSize: '11px', fontWeight: 950, color: 'var(--text-muted)', textTransform: 'uppercase' }}>{t('item_price', 'Price (₹)')}</label>
              <div style={{ position: 'relative' }}>
                <IndianRupee style={{ position: 'absolute', top: '15px', left: '16px', color: 'var(--text-muted)' }} size={16} />
                <input
                  type="number"
                  style={{ width: '100%', backgroundColor: 'var(--bg-base)', border: '2px solid var(--bg-border)', color: '#10b981', padding: '14px 16px 14px 40px', borderRadius: '16px', outline: 'none', fontSize: '18px', fontWeight: 900 }}
                  value={newItem.price}
                  onChange={(e) => setNewItem({...newItem, price: e.target.value})}
                  required
                />
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', gridColumn: 'span 6', minWidth: 0 }}>
              <label style={{ fontSize: '11px', fontWeight: 950, color: 'var(--text-muted)', textTransform: 'uppercase' }}>{t('category_name', 'Category')}</label>
              <select
                style={{width: '100%', backgroundColor: 'var(--bg-base)', border: '2px solid var(--bg-border)', color: 'var(--text-primary)', padding: '14px 16px', borderRadius: '16px', outline: 'none', fontSize: '14px', fontWeight: 700 }}
                value={newItem.category_id}
                onChange={(e) => setNewItem({...newItem, category_id: e.target.value})}
              >
                <option value="">{t('select_category', '-- Select Category --')}</option>
                {(categories || []).map(cat => (
                  <option key={cat.id} value={cat.id}>{cat.name.toUpperCase()} {showMarathi && cat.marathi_name ? `(${cat.marathi_name})` : ''}</option>
                ))}
              </select>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', gridColumn: 'span 6', minWidth: 0 }}>
              <label style={{ fontSize: '11px', fontWeight: 950, color: 'var(--text-muted)', textTransform: 'uppercase' }}>{t('description_label', 'Description')}</label>
              <input
                type="text"
                style={{ width: '100%', backgroundColor: 'var(--bg-base)', border: '2px solid var(--bg-border)', color: 'var(--text-secondary)', padding: '14px 16px', borderRadius: '16px', outline: 'none', fontSize: '14px' }}
                value={newItem.description}
                onChange={(e) => setNewItem({...newItem, description: e.target.value})}
              />
            </div>
            <button type="submit" style={{ gridColumn: 'span 12', width: '100%', backgroundColor: '#10b981', color: 'white', border: 'none', padding: '18px', borderRadius: '20px', fontSize: '16px', fontWeight: 950, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px' }}>
              <Plus size={22} strokeWidth={4} /> {t('add_item', 'Publish To Menu')}
            </button>
          </form>
        </div>

        {/* Master Menu View with Edit Capability */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
               <ListChecks size={20} style={{ color: 'var(--text-muted)' }} />
               <h3 style={{ fontSize: '14px', fontWeight: 950, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.2em', margin: 0 }}>{t('menu_management_title', 'Current Menu Catalog')}</h3>
            </div>
            
            <div style={{ position: 'relative', width: '320px', maxWidth: '100%' }}>
               <Search style={{ position: 'absolute', top: '12px', left: '16px', color: 'var(--text-muted)' }} size={16} />
               <input
                 type="text"
                 placeholder={t('search_menu', 'Search dishes or groups...')}
                 value={searchTerm}
                 onChange={(e) => { setSearchTerm(e.target.value); setCurrentPage(1); }}
                 style={{width: '100%', backgroundColor: 'var(--bg-base)', border: '2px solid var(--bg-border)', color: 'var(--text-primary)', padding: '10px 16px 10px 42px', borderRadius: '12px', outline: 'none', fontSize: '13px', fontWeight: 700 }}
               />
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {(items || []).map(item => (
              <div key={item.id} className="menu-mgmt-item-card" style={{ 
                backgroundColor: 'var(--bg-card)', 
                border: editingItemId === item.id ? '2px solid #38bdf8' : '1px solid var(--border-rgba-05)', 
                borderRadius: '16px', 
                padding: '16px 24px', 
                display: 'flex', 
                flexWrap: 'wrap',
                gap: '16px',
                alignItems: 'center', 
                justifyContent: 'space-between',
                transition: 'all 0.2s ease',
                cursor: 'default',
                maxWidth: '100%'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flex: '1 1 240px', minWidth: 0, flexWrap: 'wrap' }}>
                   <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: '1 1 160px', gap: '6px' }}>
                      <span style={{ fontSize: '9px', color: '#10b981', fontWeight: 950, textTransform: 'uppercase', letterSpacing: '0.1em', backgroundColor: 'rgba(16, 185, 129, 0.08)', padding: '2px 8px', borderRadius: '6px', width: 'fit-content', maxWidth: '100%' }}>
                        {showMarathi && item.marathi_category ? item.marathi_category : item.category_name}
                      </span>
                      {editingItemId === item.id ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', width: '100%', maxWidth: '240px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontSize: '11px', fontWeight: 900, color: '#38bdf8' }}>{t('item_no_short', 'No:')}</span>
                            <input
                              type="number"
                              min="1"
                              value={editItemData.item_number ?? ''}
                              placeholder="Item #"
                              onChange={(e) => setEditItemData({...editItemData, item_number: e.target.value})}
                              style={{background: 'var(--bg-base)', border: '1.5px solid #38bdf8', color: '#38bdf8', padding: '4px 8px', borderRadius: '8px', fontSize: '13px', fontWeight: 900, width: '80px', outline: 'none' }}
                              title="Edit Item Number"
                            />
                          </div>
                          <input placeholder="English Name" value={editItemData.name} onChange={(e) => setEditItemData({...editItemData, name: e.target.value})} style={{background: 'var(--bg-base)', border: '1px solid var(--bg-border)', color: 'var(--text-primary)', padding: '6px 10px', borderRadius: '8px', fontSize: '14px', fontWeight: 900, width: '100%' }} />
                          {showMarathi && (
                            <input placeholder="Marathi Name" value={editItemData.marathi_name} onChange={(e) => setEditItemData({...editItemData, marathi_name: e.target.value})} style={{background: 'var(--bg-base)', border: '1px solid var(--bg-border)', color: 'var(--text-primary)', padding: '6px 10px', borderRadius: '8px', fontSize: '14px', fontWeight: 900, width: '100%' }} />
                          )}
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: '12px', fontWeight: 900, color: '#0284c7', backgroundColor: 'rgba(14, 165, 233, 0.12)', border: '1px solid rgba(14, 165, 233, 0.25)', padding: '1px 7px', borderRadius: '6px', letterSpacing: '0.02em', flexShrink: 0 }}>
                              #{item.item_number || '-'}
                            </span>
                            <h4 style={{fontSize: '16px', fontWeight: 800, color: 'var(--text-primary)', margin: 0, textTransform: 'uppercase', wordBreak: 'break-word'}}>
                              {menuLanguage === 'mr' && item.marathi_name ? item.marathi_name : item.name}
                            </h4>
                          </div>
                          {showMarathi && (menuLanguage === 'mr' ? (item.marathi_name && item.name) : item.marathi_name) && (
                            <span style={{ fontSize: '14px', color: 'var(--text-muted)', fontWeight: 700, marginTop: '2px' }}>
                              {menuLanguage === 'mr' ? item.name : item.marathi_name}
                            </span>
                          )}
                        </div>
                      )}
                   </div>
                   
                   <div className="menu-mgmt-item-meta" style={{ flex: '1 1 160px', padding: '0 12px', minWidth: 0 }}>
                      {editingItemId === item.id ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          <label style={{ fontSize: '10px', fontWeight: 900, color: '#38bdf8', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{t('item_description_details', 'Item Description / Details')}</label>
                          <textarea 
                            value={editItemData.description} 
                            onChange={(e) => setEditItemData({...editItemData, description: e.target.value})} 
                            placeholder={t('enter_dish_description', 'Enter dish description, ingredients, or notes...')}
                            style={{ 
                              width: '100%', 
                              background: 'var(--bg-base)', 
                              border: '1.5px solid #38bdf8', 
                              color: 'var(--text-primary)', 
                              padding: '10px 12px', 
                              borderRadius: '10px', 
                              fontSize: '13px', 
                              fontWeight: 500, 
                              minHeight: '65px',
                              resize: 'vertical',
                              outline: 'none',
                              boxSizing: 'border-box'
                            }} 
                          />
                        </div>
                      ) : (
                        <p style={{ color: 'var(--text-muted)', fontSize: '13px', margin: 0, lineHeight: '1.4', wordBreak: 'break-word' }}>{item.description || t('no_description', 'No description provided')}</p>
                      )}
                   </div>
                </div>

                <div className="menu-mgmt-item-price-actions" style={{ display: 'flex', alignItems: 'center', gap: '20px', flexWrap: 'wrap' }}>
                   <div style={{ textAlign: 'right', minWidth: '64px' }}>
                      {editingItemId === item.id ? (
                        <div style={{ position: 'relative' }}>
                          <span style={{ position: 'absolute', left: '8px', top: '6px', color: '#10b981', fontSize: '14px', fontWeight: 900 }}>₹</span>
                          <input type="number" value={editItemData.price} onChange={(e) => setEditItemData({...editItemData, price: e.target.value})} style={{ background: 'var(--bg-base)', border: '1px solid var(--bg-border)', color: '#10b981', padding: '4px 8px 4px 20px', borderRadius: '8px', fontSize: '16px', fontWeight: 900, width: '90px' }} />
                        </div>
                      ) : (
                        <span style={{fontSize: '18px', fontWeight: 900, color: 'var(--text-primary)' }}>₹{item.price}</span>
                      )}
                   </div>

                   <div className="menu-mgmt-item-actions" style={{ display: 'flex', gap: '10px', borderLeft: '1px solid var(--border-rgba-05)', paddingLeft: '16px' }}>
                      {editingItemId === item.id ? (
                        <>
                          <button onClick={() => setEditingItemId(null)} style={{ padding: '8px', color: 'var(--text-muted)', background: 'rgba(100, 116, 139, 0.1)', border: 'none', borderRadius: '10px', cursor: 'pointer' }}><X size={18} /></button>
                          <button onClick={() => saveItemUpdate(item.id)} style={{ padding: '8px', color: '#10b981', background: 'rgba(16, 185, 129, 0.1)', border: 'none', borderRadius: '10px', cursor: 'pointer' }}><Check size={18} strokeWidth={3} /></button>
                        </>
                      ) : (
                        <>
                          <button onClick={() => togglePinItem(item)} style={{ padding: '8px', color: item.is_pinned ? '#f59e0b' : 'var(--text-muted)', background: 'none', border: 'none', cursor: 'pointer', transition: 'all 0.2s', borderRadius: '10px' }} title={item.is_pinned ? "Unpin item" : "Pin item to top"}><Pin size={18} fill={item.is_pinned ? '#f59e0b' : 'none'} /></button>
                          <button onClick={() => startEditItem(item)} style={{ padding: '8px', color: 'var(--text-muted)', background: 'none', border: 'none', cursor: 'pointer', transition: 'all 0.2s', borderRadius: '10px' }} onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'rgba(100, 116, 139, 0.1)'} onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}><Edit2 size={18} /></button>
                          <button onClick={() => deleteItem(item.id)} style={{ padding: '8px', color: '#f43f5e', background: 'none', border: 'none', cursor: 'pointer', transition: 'all 0.2s', borderRadius: '10px' }} onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'rgba(244, 63, 94, 0.1)'} onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}><Trash2 size={18} /></button>
                        </>
                      )}
                   </div>
                 </div>
              </div>
            ))}
          </div>

          {/* Pagination Bar */}
          {renderPagination('#38bdf8')}
        </div>
      </div>

      <ConfirmModal
        isOpen={confirmModal.isOpen}
        title={confirmModal.title}
        message={confirmModal.message}
        onConfirm={confirmModal.onConfirm}
        onCancel={() => setConfirmModal({ ...confirmModal, isOpen: false })}
      />
    </div>
    </div>
  );
};

export default MenuManagement;
