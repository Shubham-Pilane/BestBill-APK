import { useState, useEffect, useMemo, useRef } from 'react';
import api from '../services/api';
import { toast } from 'react-hot-toast';
import { shareBillPDFViaWhatsApp } from '../utils/pdfBill';
import { X, Plus, Minus, Receipt, Send, MessageSquare, MessageCircle, Utensils, Trash2, ChevronRight, IndianRupee, Clock, CheckCircle, Phone, ArrowLeft, RefreshCcw, Wallet, Printer, Search, ShoppingBag, ChevronUp, ChevronDown, ChevronsDown, Ticket, Ban, Edit2, Pin } from 'lucide-react';
import { QRCodeCanvas } from 'qrcode.react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import SwapModal from './SwapModal';
import { onUpdate } from '../services/socketService';
import { enrichItemsWithMarathiNames, enrichCategoriesWithMarathiNames } from '../db/localDb';

const OrderModal = ({ table, onClose, initialMenu, allTables: passedTables }) => {
  if (!table) return null;
  const { user } = useAuth();
  const { t, language, menuLanguage, getItemDisplayName, getCategoryDisplayName } = useLanguage();
  const getResolvedItemName = (item) => {
    if (!item) return '';
    if (item.marathi_name && String(item.marathi_name).trim()) return getItemDisplayName(item);
    const match = allItems.find(
      a => Number(a.id) === Number(item.menu_item_id || item.id) ||
           (item.name && String(a.name || '').toLowerCase() === String(item.name).toLowerCase())
    );
    return getItemDisplayName(match?.marathi_name ? { ...item, marathi_name: match.marathi_name } : item);
  };
  const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' && window.innerWidth < 768);
  const [categories, setCategories] = useState(initialMenu?.categories || []);
  const [allItems, setAllItems] = useState([]);
  const [items, setItems] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [kitchenNotes, setKitchenNotes] = useState('');
  const [currentPage, setCurrentPage] = useState(1);

  const [showCancelConfirmModal, setShowCancelConfirmModal] = useState(false);
  const [cancellationReason, setCancellationReason] = useState('');

  const handleConfirmCancelOrder = async () => {
    try {
      await api.post(`/tables/${table.id}/clear-order`, {
        reason: cancellationReason || 'Order Cancelled',
        items: orderItems
      });
      setOrderItems([]);
      toast.success(t('toast_order_cancelled_cleared', 'Order cancelled and table cleared!'));
      setShowCancelConfirmModal(false);
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || t('toast_failed_cancel_order', 'Failed to cancel order'));
    }
  };
  const [totalPages, setTotalPages] = useState(1);
  const [orderItems, setOrderItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showBill, setShowBill] = useState(false);
  const [billData, setBillData] = useState(null);
  const [customerPhone, setCustomerPhone] = useState('');
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState('cash');
  const [partialCashAmount, setPartialCashAmount] = useState('');
  const [partialOnlineAmount, setPartialOnlineAmount] = useState('');
  const [selectedDeliveryPartner, setSelectedDeliveryPartner] = useState('');
  const [discount, setDiscount] = useState('');
  const [discountType, setDiscountType] = useState('percentage');
  const [isSwapModalOpen, setSwapModalOpen] = useState(false);
  const [allTables, setAllTables] = useState(passedTables || []);
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [selectedSuggestionIndex, setSelectedSuggestionIndex] = useState(0);
  const searchInputRef = useRef(null);
  const suggestionRefs = useRef([]);
  const [syncingItems, setSyncingItems] = useState(new Set());
  const [editingPriceId, setEditingPriceId] = useState(null);
  const [editPriceValue, setEditPriceValue] = useState('');
  const [isSuccess, setIsSuccess] = useState(false);
  const [partyType, setPartyType] = useState('customer'); // 'customer' or 'vendor'
  const [customerName, setCustomerName] = useState('');
  const [selectedVendorId, setSelectedVendorId] = useState('');
  const [customerNameError, setCustomerNameError] = useState('');
  const [customerPhoneError, setCustomerPhoneError] = useState('');
  const [vendorError, setVendorError] = useState('');
  const [vendors, setVendors] = useState([]);
  const [isMobileCartOpen, setIsMobileCartOpen] = useState(false);
  const [customDeliveryPartners, setCustomDeliveryPartners] = useState(() => {
    try {
      const saved = localStorage.getItem('cfg_custom_delivery_partners');
      return saved ? JSON.parse(saved) : ['Zomato', 'Swiggy'];
    } catch (e) {
      return ['Zomato', 'Swiggy'];
    }
  });
  const [showAddPartnerInput, setShowAddPartnerInput] = useState(false);
  const [newPartnerName, setNewPartnerName] = useState('');
  const [partnerToDelete, setPartnerToDelete] = useState(null);
  const [partnerToRename, setPartnerToRename] = useState(null);
  const [renameValue, setRenameValue] = useState('');

  const orderCalculations = useMemo(() => {
    const subtotal = Number(
      orderItems
        .reduce((acc, i) => acc + ((parseFloat(i.price) || 0) * (parseInt(i.quantity, 10) || 0)), 0)
        .toFixed(2)
    );
    const gstRate = Number(user?.gst_percentage || 0);
    const cgstRate = Number(user?.cgst_percentage || 0);
    const sgstRate = Number(user?.sgst_percentage || 0);

    const gstAmount = Number(((subtotal * gstRate) / 100).toFixed(2));
    const cgstAmount = Number(((subtotal * cgstRate) / 100).toFixed(2));
    const sgstAmount = Number(((subtotal * sgstRate) / 100).toFixed(2));

    const preDiscount = Number((subtotal + gstAmount + cgstAmount + sgstAmount).toFixed(2));
    let discountPct = 0;
    let discountAmount = 0;
    if (discountType === 'amount') {
      const rawAmt = Math.max(0, parseFloat(discount) || 0);
      discountAmount = Math.min(preDiscount, rawAmt);
      discountPct = preDiscount > 0 ? Number(((discountAmount / preDiscount) * 100).toFixed(2)) : 0;
    } else {
      discountPct = Math.max(0, Math.min(100, parseFloat(discount) || 0));
      discountAmount = Number(((preDiscount * discountPct) / 100).toFixed(2));
    }
    const unroundedTotal = Math.max(0, Number((preDiscount - discountAmount).toFixed(2)));

    const grandTotal = Math.ceil(unroundedTotal);
    let roundOff = Number((grandTotal - unroundedTotal).toFixed(2));
    if (roundOff < 0.001 || roundOff >= 1) {
      roundOff = 0;
    }

    return {
      subtotal,
      gstRate,
      gstAmount,
      cgstRate,
      cgstAmount,
      sgstRate,
      sgstAmount,
      discountType,
      discountPct,
      discountAmount,
      unroundedTotal,
      roundOff,
      grandTotal
    };
  }, [orderItems, user?.gst_percentage, user?.cgst_percentage, user?.sgst_percentage, discount, discountType]);

  const translateFloorName = (floorName) => {
    if (!floorName) return '';
    if (language === 'mr') {
      if (floorName.toLowerCase().startsWith('floor ')) {
        const num = floorName.replace(/floor\s*/i, '');
        return `मजला ${num}`;
      }
      const floorMap = {
        'Main Hall': 'मुख्य हॉल',
        'Party Hall': 'पार्टी हॉल',
        'Rooftop': 'रूफटॉप',
        'Garden': 'गार्डन',
        'Family Section': 'फॅमिली विभाग',
        'Counter': 'काउंटर'
      };
      return floorMap[floorName] || floorName;
    }
    return floorName;
  };

  const handleAddDeliveryPartner = (e) => {
    if (e && e.preventDefault) e.preventDefault();
    const name = newPartnerName.trim();
    if (!name) return;
    const updated = Array.from(new Set([...customDeliveryPartners, name]));
    setCustomDeliveryPartners(updated);
    localStorage.setItem('cfg_custom_delivery_partners', JSON.stringify(updated));
    setSelectedDeliveryPartner(name);
    setNewPartnerName('');
    setShowAddPartnerInput(false);
    toast.success(`Added ${name}`);
  };

  const handleRenamePartner = (oldName) => {
    setPartnerToRename(oldName);
    setRenameValue(oldName);
  };

  const handleDeletePartner = (partnerName) => {
    setPartnerToDelete(partnerName);
  };

  const isOnlineCounter = String(table?.table_number || table?.id || '').toLowerCase().includes('online');
  const isTokenCounter = String(table?.table_number || table?.id || '').toLowerCase().includes('token');
  const isParcelCounter = table?.table_number === 'Parcel Counter';
  const cancelOrdersEnabled = user?.cancelOrdersEnabled === true;
  const isWaiterAccessEnabled = user?.role === 'waiter' || user?.waiterModuleEnabled || localStorage.getItem('cfg_waiter_module') === 'true';
  const showKotButton = (user?.simpleKotEnabled || user?.kotEnabled || isWaiterAccessEnabled) && !isTokenCounter;

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (selectedPaymentMethod === 'credit') {
      const fetchVendors = async () => {
        try {
          const res = await api.get('/credit/vendors');
          setVendors(res.data || []);
        } catch (err) {
          toast.error('Failed to load vendors');
        }
      };
      fetchVendors();
    }
  }, [selectedPaymentMethod]);


  const fetchAllMenu = async () => {
    try {
      const res = await api.get('/menu/items');
      const raw = res.data || [];
      setAllItems(await enrichItemsWithMarathiNames(raw));
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    const fetchData = async () => {
      if (!table || !table.id) return;
      try {
        const needsOrderFetch = !!table?.active_order_id;
        const needsStaticFetch = !initialMenu || !passedTables;

        const [catRes, orderRes, tablesRes] = await Promise.all([
          needsStaticFetch ? api.get('/menu/categories') : Promise.resolve({ data: initialMenu?.categories }),
          needsOrderFetch ? api.get(`/tables/${table.id}/order`) : Promise.resolve({ data: { items: [] } }),
          needsStaticFetch ? api.get('/tables') : Promise.resolve({ data: passedTables })
        ]);

        if (needsStaticFetch) {
            setCategories(await enrichCategoriesWithMarathiNames(catRes.data || []));
            setAllTables(tablesRes.data || []);
        } else if (Array.isArray(initialMenu?.categories) && initialMenu.categories.length > 0) {
            setCategories(await enrichCategoriesWithMarathiNames(initialMenu.categories));
        }
        setOrderItems(orderRes.data?.items || []);
        
        await fetchAllMenu();
        
        setLoading(false);
      } catch (err) {
        console.error('Modal Init Error:', err);
        toast.error('Initialization failed');
      }
    };
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table?.id]);

  const togglePinItem = async (e, item) => {
    e.stopPropagation();
    try {
      const res = await api.put(`/menu/items/${item.id}/pin`);
      const isPinned = Boolean(res.data.is_pinned);
      setAllItems(prev => prev.map(i => i.id === item.id ? { ...i, is_pinned: isPinned } : i));
      toast.success(isPinned ? `Pinned ${item.name} to top!` : `Unpinned ${item.name}`);
    } catch (err) {
      toast.error('Failed to update pin status');
    }
  };

  useEffect(() => {
    if (!table?.id) return;
    const unsubscribe = onUpdate(async () => {
      try {
        const orderRes = await api.get(`/tables/${table.id}/order`);
        setOrderItems(orderRes.data?.items || []);
      } catch (err) {}
    });
    return () => unsubscribe();
  }, [table?.id]);

  useEffect(() => {
    let filtered = [...allItems];
    if (selectedCategory && selectedCategory !== 'all') {
      filtered = filtered.filter(i => String(i.category_id) === String(selectedCategory));
    }
    const trimmedQuery = searchQuery.trim().toLowerCase();
    const hasSearch = trimmedQuery.length > 0;
    if (hasSearch) {
      const query = trimmedQuery.replace(/\s/g, '');
      filtered = filtered.filter(i => {
        if (i.item_number !== undefined && i.item_number !== null && i.item_number !== '') {
          const itemNumStr = String(i.item_number).trim();
          if (itemNumStr === trimmedQuery || itemNumStr.startsWith(trimmedQuery)) return true;
        }

        const name = (i.name || '').toLowerCase();
        const marathiName = (i.marathi_name || '').toLowerCase();
        const categoryName = (i.category_name || '').toLowerCase();
        if (name.includes(trimmedQuery) || marathiName.includes(trimmedQuery) || categoryName.includes(trimmedQuery)) return true;
        
        let patternIdx = 0;
        for (let char of name) {
          if (char === query[patternIdx]) patternIdx++;
          if (patternIdx === query.length) return true;
        }

        patternIdx = 0;
        for (let char of marathiName) {
          if (char === query[patternIdx]) patternIdx++;
          if (patternIdx === query.length) return true;
        }

        patternIdx = 0;
        for (let char of categoryName) {
          if (char === query[patternIdx]) patternIdx++;
          if (patternIdx === query.length) return true;
        }

        return false;
      });
    }

    filtered.sort((a, b) => {
      if (hasSearch) {
        const aNumStr = (a.item_number !== undefined && a.item_number !== null && a.item_number !== '') ? String(a.item_number).trim() : '';
        const bNumStr = (b.item_number !== undefined && b.item_number !== null && b.item_number !== '') ? String(b.item_number).trim() : '';
        const aMatchRank = aNumStr === trimmedQuery ? 0 : (aNumStr.startsWith(trimmedQuery) ? 1 : 2);
        const bMatchRank = bNumStr === trimmedQuery ? 0 : (bNumStr.startsWith(trimmedQuery) ? 1 : 2);
        if (aMatchRank !== bMatchRank) return aMatchRank - bMatchRank;
      } else {
        if (a.is_pinned && !b.is_pinned) return -1;
        if (!a.is_pinned && b.is_pinned) return 1;
      }

      const numA = (a.item_number !== undefined && a.item_number !== null && a.item_number !== '') ? Number(a.item_number) : 999999;
      const numB = (b.item_number !== undefined && b.item_number !== null && b.item_number !== '') ? Number(b.item_number) : 999999;
      if (numA !== numB) return numA - numB;

      return String(a.name || '').localeCompare(String(b.name || ''));
    });

    setTotalPages(Math.ceil(filtered.length / 10) || 1);
    const startIndex = (currentPage - 1) * 10;
    setItems(filtered.slice(startIndex, startIndex + 10));
    
    if (hasSearch) {
      setSuggestions(filtered);
    } else {
      setSuggestions([]);
    }
  }, [allItems, currentPage, selectedCategory, searchQuery]);

  useEffect(() => {
    if (suggestions.length > 0) {
      setSelectedSuggestionIndex(0);
    } else {
      setSelectedSuggestionIndex(-1);
    }
  }, [suggestions]);

  const addToOrder = async (item) => {
    // Optimistic Update
    const originalItems = [...orderItems];
    let found = false;
    const newItems = originalItems.map(i => {
      if (i.menu_item_id === item.id || i.id === item.id) {
        found = true;
        return { ...i, quantity: i.quantity + 1 };
      }
      return i;
    });
    if (!found) {
      newItems.push({ ...item, quantity: 1, menu_item_id: item.id, tempId: Date.now() });
    }
    setOrderItems(newItems);
    toast.success(`+ ${getItemDisplayName(item)}`, { id: `add-${item.id}` });

    try {
      const res = await api.post(`/tables/${table.id}/order`, {
        menuItemId: item.id,
        quantity: 1
      });
      // Replace with official state from backend to ensure all IDs are perfect
      setOrderItems(res.data.items);
    } catch (err) {
      setOrderItems(originalItems);
      toast.error('Add failed');
    }
  };

  const updateQuantity = async (itemId, change) => {
    const item = orderItems.find(i => i.id === itemId || i.menu_item_id === itemId || i.tempId === itemId);
    if (!item) return;
    
    const newQty = item.quantity + change;
    if (newQty < 1) return removeFromOrder(itemId);

    // Optimistic Update
    const originalItems = [...orderItems];
    setOrderItems(prev => prev.map(i => (i.id === itemId || i.menu_item_id === itemId || i.tempId === itemId) ? { ...i, quantity: newQty } : i));

    try {
      const targetId = item.id || item.menu_item_id;
      await api.put(`/tables/${table.id}/order/items/${targetId}`, { quantity: newQty });
      // We rely entirely on our optimistic state, no need to overwrite with API response
    } catch (err) {
      if (err.response?.status !== 404) {
        setOrderItems(originalItems);
        toast.error('Sync failed');
      }
    }
  };

  const removeFromOrder = async (itemId) => {
    if (!itemId || syncingItems.has(itemId)) return;
    
    const originalItems = [...orderItems];
    setSyncingItems(prev => new Set(prev).add(itemId));
    setOrderItems(prev => prev.filter(i => i.id !== itemId));
    
    try {
      const res = await api.delete(`/tables/${table.id}/order/items/${itemId}`);
      if (res.data.order_deleted) {
         toast.success(t('toast_table_cleared', 'Table Cleared'), { icon: '✨' });
         onClose();
      }
    } catch (err) {
      setOrderItems(originalItems);
      if (err.response?.status !== 404) {
        toast.error(t('toast_removal_failed', 'Removal failed'));
      }
    } finally {
      setSyncingItems(prev => {
        const next = new Set(prev);
        next.delete(itemId);
        return next;
      });
    }
  };

  const savePriceChange = async (orderItemId, menuItemId) => {
    try {
      // Find the full menu item to preserve other fields
      const originalItem = items.find(i => i.id === menuItemId);
      if (originalItem && editPriceValue) {
        await api.put(`/menu/items/${menuItemId}`, {
           ...originalItem,
           price: parseFloat(editPriceValue)
        });
        
        // Update local items state
        setItems(items.map(i => i.id === menuItemId ? { ...i, price: parseFloat(editPriceValue) } : i));
        
        // Update local orderItems state
        setOrderItems(orderItems.map(i => i.id === orderItemId ? { ...i, price: parseFloat(editPriceValue) } : i));
        
        toast.success(t('toast_price_updated_master', 'Price updated in master menu'));
      }
      setEditingPriceId(null);
    } catch (err) {
      toast.error(t('toast_failed_update_price', 'Failed to update price'));
      setEditingPriceId(null);
    }
  };

  const generateBill = async () => {
    try {
      const res = await api.post(`/tables/${table.id}/bill`, { 
        discount_percentage: orderCalculations.discountPct,
        discount_type: discountType,
        discount_amount: orderCalculations.discountAmount,
        discount_value: discount
      });
      setBillData(res.data);
      setShowBill(true);
      toast.success(t('toast_bill_finalized', 'Bill finalized!'), {
        icon: '🧾',
        style: { borderRadius: '16px', background: 'var(--bg-card)', color: 'var(--text-primary)', fontWeight: 900 }
      });
    } catch (err) {
      toast.error(err.response?.data?.message || t('toast_billing_failed', 'Billing failed'));
    }
  };

  const sendToKitchen = async () => {
    if (orderItems.length === 0) return toast.error(t('toast_no_items_to_send', 'No items to send'));
    const tKotLoading = toast.loading(t('toast_sending_kot', 'Sending KOT to kitchen...'));
    try {
      const res = await api.post(`/tables/${table.id}/order/kot`, {
        waiter: user?.role === 'waiter' ? user.name : null,
        notes: kitchenNotes
      });
      
      if (res.data && res.data.success === false) {
          toast.error(res.data.message || 'No new item added to cart', { id: tKotLoading });
          return;
      }
      
      toast.success(
        res.data?.kot_number
          ? `${t('toast_kot_sent_kitchen', 'KOT Sent to Kitchen!')} (#${res.data.kot_number})`
          : t('toast_kot_sent_kitchen', 'KOT Sent to Kitchen!'),
        { id: tKotLoading }
      );
      
      if (table.table_number !== 'Parcel Counter') {
        onClose();
        // Force navigation to dashboard just in case the user feels they are not redirected
        if (window.location.hash !== '#/') {
            window.location.hash = '#/';
        }
      }
    } catch (err) {
      const errorMsg = err.response?.data?.message || 'Failed to print KOT';
      toast.error(errorMsg, { id: tKotLoading });
    }
  };
  const validateCreditDetails = () => {
    let isValid = true;
    setCustomerNameError('');
    setCustomerPhoneError('');
    setVendorError('');

    if (selectedPaymentMethod === 'credit') {
      if (partyType === 'customer') {
        if (!customerName.trim()) {
          setCustomerNameError(t('please_fill_out_this_field', 'Please fill out this field'));
          isValid = false;
        }
        if (!customerPhone.trim()) {
          setCustomerPhoneError(t('please_fill_out_this_field', 'Please fill out this field'));
          isValid = false;
        }
      } else if (partyType === 'vendor') {
        if (!selectedVendorId) {
          setVendorError(t('please_fill_out_this_field', 'Please fill out this field'));
          isValid = false;
        }
      }
    }
    return isValid;
  };

  const validatePartialPayment = () => {
    if (selectedPaymentMethod !== 'partial') return true;
    const billTotal = parseFloat(billData?.final_amount || 0);
    const cash = parseFloat(partialCashAmount || 0);
    const online = parseFloat(partialOnlineAmount || 0);

    if (isNaN(cash) || isNaN(online)) {
      toast.error(t('invalid_partial_amounts', 'Please enter valid numbers for Cash and Online amounts'));
      return false;
    }
    if (cash < 0 || online < 0) {
      toast.error(t('partial_cannot_be_negative', 'Payment amounts cannot be negative'));
      return false;
    }
    if (cash > billTotal || online > billTotal) {
      toast.error(t('partial_cannot_exceed_total', 'Neither payment amount can exceed the total bill amount'));
      return false;
    }
    if (cash === 0 && online === 0) {
      toast.error(t('partial_at_least_one', 'At least one payment amount must be greater than zero'));
      return false;
    }
    const sum = Math.round((cash + online) * 100) / 100;
    const roundedTotal = Math.round(billTotal * 100) / 100;
    const diff = Math.round(Math.abs(sum - roundedTotal) * 100) / 100;
    if (diff > 0.01) {
      if (sum < roundedTotal) {
        toast.error(`₹${(roundedTotal - sum).toFixed(2)} ${t('remaining_to_allocate', 'remaining to allocate')}`);
      } else {
        toast.error(`₹${(sum - roundedTotal).toFixed(2)} ${t('excess_amount', 'excess amount (exceeds bill)')}`);
      }
      return false;
    }
    return true;
  };

  const printToken = async () => {
    if (!billData) return;
    if (!validateCreditDetails()) return;
    if (selectedPaymentMethod === 'partial' && !validatePartialPayment()) return;
    try {
      const cashVal = selectedPaymentMethod === 'partial' ? parseFloat(partialCashAmount || 0) : undefined;
      const onlineVal = selectedPaymentMethod === 'partial' ? parseFloat(partialOnlineAmount || 0) : undefined;
      await api.post(`/bills/${billData.id}/print`, { 
        paymentMethod: selectedPaymentMethod, 
        isToken: true,
        cash_amount: cashVal,
        online_amount: onlineVal
      });
      toast.success('Token ticket sent to printer!');
    } catch (err) {
      console.error('Token print failed:', err);
      toast.error(err.response?.data?.message || 'Token print failed');
    }
  };

  const printBill = async () => {
    if (!billData) return;
    if (!validateCreditDetails()) return;
    if (selectedPaymentMethod === 'partial' && !validatePartialPayment()) return;
    try {
      const cashVal = selectedPaymentMethod === 'partial' ? parseFloat(partialCashAmount || 0) : undefined;
      const onlineVal = selectedPaymentMethod === 'partial' ? parseFloat(partialOnlineAmount || 0) : undefined;
      await api.post(`/bills/${billData.id}/print`, { 
        paymentMethod: selectedPaymentMethod,
        cash_amount: cashVal,
        online_amount: onlineVal
      });
      toast.success(t('toast_bill_finalized', 'Bill finalized!'));
      if (!billData.is_paid) {
        await confirmPayment(selectedPaymentMethod);
      }
    } catch (err) {
      console.error('Print failed:', err);
      try {
        if (!billData.is_paid) {
          await confirmPayment(selectedPaymentMethod);
        } else {
          toast.success(t('toast_bill_finalized', 'Bill finalized!'));
        }
      } catch (confirmErr) {
        toast.error(confirmErr.response?.data?.message || 'Settlement failed');
      }
    }
  };

  const settleWithoutPrint = async () => {
    if (!billData) return;
    if (!validateCreditDetails()) return;
    if (selectedPaymentMethod === 'partial' && !validatePartialPayment()) return;
    try {
      if (!billData.is_paid) {
        await confirmPayment(selectedPaymentMethod);
      } else {
        toast.success(t('toast_payment_settled_success', 'Transaction settled!'));
      }
    } catch (err) {
      console.error('Settlement failed:', err);
      toast.error(err.response?.data?.message || 'Settlement failed');
    }
  };

  const rollbackBill = async () => {
    if (billData?.is_paid) return toast.error('Paid invoices cannot be rolled back');
    try {
      await api.delete(`/tables/${table.id}/bill/${billData.id}`);
      setShowBill(false);
      setBillData(null);
      toast.success('Bill cancelled. Returning to order.');
    } catch (err) {
      toast.error('Rollback failed');
    }
  };

  const confirmPayment = async (method = 'upi') => {
    try {
       if (method === 'credit') {
          if (!validateCreditDetails()) return;
          const payload = {
            bill_id: billData.id,
            party_type: partyType,
            amount: parseFloat(billData.final_amount),
            vendor_id: partyType === 'vendor' ? Number(selectedVendorId) : null,
            customer_name: partyType === 'customer' ? customerName : null,
            customer_phone: partyType === 'customer' ? customerPhone : null
          };
          await api.post('/credit/save', payload);
          setBillData(prev => ({ ...prev, is_paid: false, payment_method: 'credit' }));
          setIsSuccess(true);
          toast.success(t('toast_payment_settled_success', 'Credit Bill Recorded!'));
          setTimeout(() => {
             onClose();
          }, 1800);
          return;
       }
       if (method === 'partial') {
          if (!validatePartialPayment()) return;
          const cashVal = parseFloat(partialCashAmount || 0);
          const onlineVal = parseFloat(partialOnlineAmount || 0);
          await api.put(`/tables/bill/${billData.id}/pay`, { 
            method: 'partial',
            cash_amount: cashVal,
            online_amount: onlineVal
          });
          setBillData(prev => ({ 
            ...prev, 
            is_paid: true, 
            payment_method: 'partial',
            cash_amount: cashVal,
            online_amount: onlineVal
          }));
       } else {
          await api.put(`/tables/bill/${billData.id}/pay`, { method });
          setBillData(prev => ({ 
            ...prev, 
            is_paid: true, 
            payment_method: method,
            cash_amount: method === 'cash' ? prev.final_amount : 0,
            online_amount: (method === 'upi' || method === 'online') ? prev.final_amount : 0
          }));
       }
       setIsSuccess(true);
       toast.success(t('toast_payment_settled_success', 'Transaction Completed'));
       
       setTimeout(() => {
          onClose();
       }, 1800);
    } catch (err) {
       toast.error(err.response?.data?.message || 'Payment verification failed');
    }
  };

  const sendNotification = async (method) => {
    if (!customerPhone || customerPhone.length < 10) {
      return toast.error('Enter a valid mobile number');
    }
    try {
      await api.post(`/tables/${table.id}/bill/send`, { 
        method, 
        customerPhone,
        billId: billData.bill_number || billData.id
      });
      toast.success(`Invoice dispatched via ${method.toUpperCase()}!`);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Transmission failed');
    }
  };

  const handleSwapTable = async (targetTableId) => {
    try {
      await api.post(`/tables/${table.id}/swap`, { targetTableId });
      toast.success('Table migration successful');
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Swap protocol failed');
    }
  };
  const handleSearchChange = (e) => {
    const query = e.target.value;
    setSearchQuery(query);
    setCurrentPage(1);
  };

  const handleSearchKeyDown = (e) => {
    if (suggestions.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedSuggestionIndex(prev => {
        const nextIdx = prev < suggestions.length - 1 ? prev + 1 : 0;
        const el = suggestionRefs.current[nextIdx];
        if (el) el.scrollIntoView({ block: 'nearest' });
        return nextIdx;
      });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedSuggestionIndex(prev => {
        const nextIdx = prev > 0 ? prev - 1 : suggestions.length - 1;
        const el = suggestionRefs.current[nextIdx];
        if (el) el.scrollIntoView({ block: 'nearest' });
        return nextIdx;
      });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosenIdx = selectedSuggestionIndex >= 0 && selectedSuggestionIndex < suggestions.length
        ? selectedSuggestionIndex
        : 0;
      const targetItem = suggestions[chosenIdx];
      if (targetItem) {
        addToOrder(targetItem);
        setSearchQuery('');
        setSuggestions([]);
        setSelectedSuggestionIndex(0);
        setTimeout(() => {
          if (searchInputRef.current) searchInputRef.current.focus();
        }, 10);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setSearchQuery('');
      setSuggestions([]);
      setSelectedSuggestionIndex(0);
    }
  };

  const shareViaWhatsApp = async () => {
    if (!customerPhone) {
      toast.error('Please enter a phone number first');
      return;
    }
    if (selectedPaymentMethod === 'partial' && !validatePartialPayment()) return;
    const toastId = toast.loading('Generating WhatsApp PDF bill...');
    try {
      const cashVal = selectedPaymentMethod === 'partial' ? parseFloat(partialCashAmount || 0) : (selectedPaymentMethod === 'cash' ? parseFloat(billData.final_amount) : 0);
      const onlineVal = selectedPaymentMethod === 'partial' ? parseFloat(partialOnlineAmount || 0) : (selectedPaymentMethod === 'upi' ? parseFloat(billData.final_amount) : 0);
      await shareBillPDFViaWhatsApp(
        { 
          ...billData, 
          table: table.table_numberByFloor || table.table_number, 
          delivery_partner: selectedDeliveryPartner,
          payment_method: selectedPaymentMethod,
          cash_amount: cashVal,
          online_amount: onlineVal
        },
        user,
        customerPhone
      );
      toast.success('WhatsApp PDF bill generated!', { id: toastId });
      if (!billData.is_paid) {
        await confirmPayment(selectedPaymentMethod);
      } else {
        onClose();
      }
    } catch (e) {
      toast.error('Failed to share PDF bill: ' + e.message, { id: toastId });
    }
  };

  const upiId = user?.upi_id || '';
  const hname = user?.hotel_name || '';
  const amountVal = billData?.final_amount || 0;
  const upiLink = `upi://pay?pa=${upiId}&pn=${encodeURIComponent(hname)}&am=${amountVal}&cu=INR`;

  if (loading) return null;

  return (
    <div className="order-modal-overlay" style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(2, 6, 23, 0.95)', backdropFilter: 'blur(12px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '16px' }}>
      <div className="order-modal-container" style={{ width: '100%', maxWidth: '1280px', height: '92vh', backgroundColor: 'var(--bg-base)', borderRadius: '32px', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 30px 90px rgba(0,0,0,0.9)', border: '1px solid var(--border-color)' }}>
        
        {/* Header - Matching Screenshot Style */}
        <div className="order-modal-header" style={{ padding: '16px 24px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--bg-card)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div style={{
              minWidth: '48px', 
              padding: '0 8px',
              height: '48px', 
              backgroundColor: '#10b981', 
              borderRadius: '16px', 
              display: 'flex', 
              alignItems: 'center', 
              justifyContent: 'center', 
              color: '#ffffff', 
              fontWeight: 950, 
              fontSize: String(table.table_number || '').length > 6 ? '14px' : '22px',
              whiteSpace: 'nowrap',
              flexShrink: 0,
              boxShadow: '0 4px 16px rgba(16, 185, 129, 0.4)'
            }}>
              {String(table.table_number || table.id || '').toLowerCase().includes('parcel') 
                ? 'PC' 
                : String(table.table_number || table.id || '').toLowerCase().includes('token') 
                  ? 'TC' 
                  : String(table.table_number || table.id || '').toLowerCase().includes('online')
                    ? 'ONLINE'
                    : (table.table_number || table.id)
              }
            </div>
            <div>
              <h2 style={{ fontSize: '20px', fontWeight: 900, color: 'var(--text-primary)', margin: 0, letterSpacing: '-0.02em', display: 'flex', alignItems: 'center', gap: '10px' }}>
                {String(table.table_number || '').toLowerCase().includes('parcel') 
                  ? t('parcel_counter_summary', 'Parcel Counter Summary') 
                  : String(table.table_number || '').toLowerCase().includes('token') 
                    ? t('token_counter_summary', 'Token Counter Summary') 
                    : String(table.table_number || '').toLowerCase().includes('online')
                      ? (selectedDeliveryPartner ? `${selectedDeliveryPartner.toUpperCase()} Order` : t('online_order_summary', 'Online Order Summary'))
                      : table.floor 
                        ? `${t('table_title', 'Table')} ${table.table_number || table.id} (${translateFloorName(table.floor)})` 
                        : `${t('table_title', 'Table')} ${table.table_number || table.id}`
                }
              </h2>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '2px' }}>
                 <span style={{ fontSize: '10px', fontWeight: 900, color: '#10b981', letterSpacing: '0.08em', textTransform: 'uppercase' }}>BESTBILL POS</span>
                 {table.active_order_id && !showBill && (
                    <button onClick={() => setSwapModalOpen(true)} style={{ backgroundColor: 'rgba(14, 165, 233, 0.15)', border: '1px solid #0ea5e9', color: '#38bdf8', padding: '2px 8px', borderRadius: '6px', fontSize: '10px', fontWeight: 900, cursor: 'pointer' }}>SWAP TABLE</button>
                 )}
              </div>
            </div>
          </div>
          <button 
            onClick={onClose} 
            style={{ 
              width: '40px', 
              height: '40px', 
              borderRadius: '50%', 
              backgroundColor: 'var(--border-rgba-05)', 
              border: '1px solid var(--border-color)', 
              color: 'var(--text-secondary)', 
              cursor: 'pointer', 
              display: 'flex', 
              alignItems: 'center', 
              justifyContent: 'center',
              transition: 'all 0.2s'
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Content Section */}
        <div className="order-modal-content" style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
          
          {/* Left Panel: Search & Menu Items */}
          <div className="order-modal-menu" style={{ flex: 1, borderRight: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', overflow: 'hidden', minWidth: 0, backgroundColor: 'var(--bg-base)' }}>
            
            {/* Top Bar: Search Input & Category Scroll Bar */}
            <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '14px', backgroundColor: 'var(--bg-card)', borderBottom: '1px solid var(--border-color)' }}>
              
              {/* Search Menu Input */}
              <div className="search-bar-container" style={{ position: 'relative', width: '100%' }}>
                <div style={{ position: 'absolute', left: '16px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }}>
                  <Search size={16} />
                </div>
                <input 
                   ref={searchInputRef}
                   type="text" 
                   placeholder={t('search_menu', 'Search by no. or dish...')}
                   value={searchQuery}
                   onChange={handleSearchChange}
                   onKeyDown={handleSearchKeyDown}
                   style={{
                     width: '100%', 
                     padding: '12px 40px 12px 44px', 
                     borderRadius: '16px', 
                     backgroundColor: 'var(--input-bg)', 
                     border: '1px solid var(--border-color)', 
                     color: 'var(--text-primary)', 
                     fontWeight: 700, 
                     outline: 'none', 
                     fontSize: '14px',
                     boxSizing: 'border-box'
                   }}
                />
                {searchQuery && (
                  <button 
                    onClick={() => { setSearchQuery(''); setSuggestions([]); setSelectedSuggestionIndex(0); }}
                    style={{ position: 'absolute', right: '14px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: 'rgba(255, 255, 255, 0.5)', cursor: 'pointer', padding: 0, display: 'flex', alignItems: 'center' }}
                  >
                    <X size={16} />
                  </button>
                )}

                {/* Suggestions Dropdown */}
                {suggestions.length > 0 && (
                  <div className="search-suggestions-scrollbar" style={{ position: 'absolute', top: '100%', left: 0, right: 0, backgroundColor: 'var(--bg-card)', borderRadius: '16px', marginTop: '6px', boxShadow: '0 20px 50px rgba(0,0,0,0.8)', zIndex: 100, border: '1px solid var(--border-color)', overflowY: 'auto', maxHeight: '280px' }}>
                    {suggestions.map((s, idx) => {
                      const isSelected = idx === selectedSuggestionIndex;
                      return (
                        <div
                          key={s.id}
                          ref={el => suggestionRefs.current[idx] = el}
                          onMouseEnter={() => setSelectedSuggestionIndex(idx)}
                          onClick={() => {
                            addToOrder(s);
                            setSearchQuery('');
                            setSuggestions([]);
                            setSelectedSuggestionIndex(0);
                          }}
                          style={{
                            padding: '12px 18px',
                            cursor: 'pointer',
                            borderBottom: '1px solid var(--border-color)',
                            color: isSelected ? '#ffffff' : 'var(--text-primary)',
                            fontWeight: 800,
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            backgroundColor: isSelected ? '#0ea5e9' : 'transparent',
                            borderLeft: isSelected ? '4px solid #38bdf8' : '4px solid transparent'
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                            <Plus size={14} color={isSelected ? '#ffffff' : '#0ea5e9'} style={{ flexShrink: 0 }} />
                            {s.item_number ? (
                              <span style={{ fontSize: '11px', fontWeight: 900, color: isSelected ? '#ffffff' : '#0ea5e9', backgroundColor: isSelected ? 'rgba(255,255,255,0.2)' : 'rgba(14, 165, 233, 0.14)', padding: '1px 6px', borderRadius: '5px', flexShrink: 0 }}>
                                #{s.item_number}
                              </span>
                            ) : null}
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textTransform: 'uppercase' }}>
                              {getItemDisplayName(s)}
                            </span>
                          </div>
                          <span style={{ color: isSelected ? '#ffffff' : '#10b981', fontWeight: 900, flexShrink: 0, marginLeft: '8px' }}>₹{s.price}</span>
                        </div>
                      );
                    })}
                    {suggestions.length > 4 && (
                      <div style={{
                        position: 'sticky',
                        bottom: 0,
                        backgroundColor: 'var(--bg-card)',
                        borderTop: '1px solid var(--border-color)',
                        padding: '8px 12px',
                        textAlign: 'center',
                        fontSize: '11px',
                        fontWeight: 900,
                        color: '#0ea5e9',
                        letterSpacing: '0.05em',
                        textTransform: 'uppercase',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '4px',
                        boxShadow: '0 -4px 10px rgba(0,0,0,0.3)',
                        zIndex: 10
                      }}>
                        <span>SCROLL FOR MORE RESULTS</span>
                        <ChevronDown size={14} />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Horizontal Category Bar */}
              <div className="category-bar" style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '2px' }}>
                <button 
                  onClick={() => { setSelectedCategory('all'); setCurrentPage(1); }} 
                  style={{
                    padding: '8px 16px', 
                    borderRadius: '20px', 
                    border: 'none', 
                    fontWeight: 800, 
                    cursor: 'pointer', 
                    backgroundColor: selectedCategory === 'all' ? '#0ea5e9' : 'var(--border-rgba-05)', 
                    color: selectedCategory === 'all' ? '#ffffff' : 'var(--text-secondary)', 
                    fontSize: '11px', 
                    whiteSpace: 'nowrap',
                    letterSpacing: '0.03em',
                    transition: 'all 0.15s'
                  }}
                >
                  {t('all_items', 'ALL ITEMS')}
                </button>
                {categories.map(cat => (
                  <button 
                    key={cat.id} 
                    onClick={() => { setSelectedCategory(cat.id); setCurrentPage(1); }} 
                    style={{
                      padding: '8px 16px', 
                      borderRadius: '20px', 
                      border: 'none', 
                      fontWeight: 800, 
                      cursor: 'pointer', 
                      backgroundColor: selectedCategory === cat.id ? '#0ea5e9' : 'var(--border-rgba-05)', 
                      color: selectedCategory === cat.id ? '#ffffff' : 'var(--text-secondary)', 
                      fontSize: '11px', 
                      whiteSpace: 'nowrap',
                      letterSpacing: '0.03em',
                      transition: 'all 0.15s'
                    }}
                  >
                    {String(getCategoryDisplayName(cat)).toUpperCase()}
                  </button>
                ))}
              </div>

            </div>
            
            {/* Menu Items List - Compact Single-Line Cards */}
            <div style={{ flex: 1, padding: isMobile ? '8px 10px' : '12px 16px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: isMobile ? '6px' : '8px', paddingBottom: isMobile && orderItems.length > 0 ? '80px' : (isMobile ? '12px' : '16px') }}>
              {items.map(item => {
                const cartItem = orderItems.find(i => (i.menu_item_id || i.id) === item.id);
                const currentQty = cartItem ? cartItem.quantity : 0;

                return (
                  <div 
                    key={item.id} 
                    onClick={() => { if (currentQty === 0) addToOrder(item); }} 
                    style={{ 
                      backgroundColor: currentQty > 0 ? 'rgba(14, 165, 233, 0.1)' : 'var(--bg-card)', 
                      border: currentQty > 0 ? '1px solid #0ea5e9' : '1px solid var(--border-color)', 
                      padding: isMobile ? '7px 10px' : '10px 14px', 
                      borderRadius: isMobile ? '10px' : '12px', 
                      minHeight: isMobile ? '44px' : '46px',
                      cursor: 'pointer', 
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: isMobile ? '6px' : '10px',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flex: 1, minWidth: 0 }}>
                      {item.item_number ? (
                        <span style={{ fontSize: '10px', fontWeight: 900, color: '#0284c7', backgroundColor: 'rgba(14, 165, 233, 0.12)', border: '1px solid rgba(14, 165, 233, 0.25)', padding: '1px 6px', borderRadius: '5px', flexShrink: 0 }}>
                          #{item.item_number}
                        </span>
                      ) : null}
                      <span
                        title={getItemDisplayName(item)}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          fontSize: isMobile ? '13px' : '14px',
                          fontWeight: 800,
                          color: 'var(--text-primary)',
                          textTransform: 'uppercase',
                          letterSpacing: '0.01em',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          display: 'block',
                          lineHeight: 1.25
                        }}
                      >
                        {getItemDisplayName(item)}
                      </span>
                    </div>
                    
                    <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? '6px' : '12px', flexShrink: 0 }}>
                      <span style={{ color: '#10b981', fontSize: isMobile ? '13px' : '15px', fontWeight: 900, whiteSpace: 'nowrap' }}>₹{item.price}</span>
                      
                      {currentQty === 0 ? (
                        <button 
                          onClick={(e) => { e.stopPropagation(); addToOrder(item); }}
                          aria-label={`Add ${getItemDisplayName(item)}`}
                          style={{
                            minWidth: isMobile ? '32px' : '64px',
                            height: '30px',
                            padding: isMobile ? '0 8px' : '0 10px',
                            borderRadius: '8px',
                            border: '1px solid #0ea5e9',
                            backgroundColor: 'rgba(14, 165, 233, 0.15)',
                            color: '#38bdf8',
                            fontWeight: 900,
                            fontSize: '12px',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '4px',
                            flexShrink: 0
                          }}
                        >
                          <Plus size={15} strokeWidth={3} />
                          {!isMobile && <span>{t('add_btn', 'ADD')}</span>}
                        </button>
                      ) : (
                        <div 
                          onClick={(e) => e.stopPropagation()}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: isMobile ? '5px' : '8px',
                            backgroundColor: '#0ea5e9',
                            borderRadius: '8px',
                            padding: isMobile ? '3px 7px' : '4px 9px',
                            height: '30px',
                            boxShadow: '0 2px 8px rgba(14, 165, 233, 0.35)',
                            flexShrink: 0
                          }}
                        >
                          <button 
                            onClick={() => updateQuantity(cartItem.id, -1)}
                            style={{ border: 'none', background: 'none', color: '#ffffff', cursor: 'pointer', padding: '2px', display: 'flex', alignItems: 'center' }}
                          >
                            <Minus size={13} strokeWidth={3} />
                          </button>
                          <span style={{ color: '#ffffff', fontWeight: 950, fontSize: '13px', minWidth: '14px', textAlign: 'center' }}>
                            {currentQty}
                          </span>
                          <button 
                            onClick={() => addToOrder(item)}
                            style={{ border: 'none', background: 'none', color: '#ffffff', cursor: 'pointer', padding: '2px', display: 'flex', alignItems: 'center' }}
                          >
                            <Plus size={13} strokeWidth={3} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Pagination */}
              {(() => {
                const getPages = () => {
                  const pages = [];
                  if (totalPages <= 7) { for (let i = 1; i <= totalPages; i++) pages.push(i); return pages; }
                  pages.push(1);
                  if (currentPage > 4) pages.push('...');
                  const start = Math.max(2, currentPage - 1);
                  const end = Math.min(totalPages - 1, currentPage + 1);
                  for (let i = start; i <= end; i++) pages.push(i);
                  if (currentPage < totalPages - 3) pages.push('...');
                  pages.push(totalPages);
                  return pages;
                };
                if (totalPages <= 1) return null;
                const btn = { height: '34px', minWidth: '34px', borderRadius: '8px', border: 'none', cursor: 'pointer', fontWeight: 800, fontSize: '12px', transition: 'all 0.15s' };
                return (
                  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '6px', marginTop: '16px', flexWrap: 'wrap' }}>
                    <button disabled={currentPage === 1} onClick={() => setCurrentPage(currentPage - 1)}
                      style={{ ...btn, padding: '0 10px', backgroundColor: currentPage === 1 ? 'var(--border-rgba-05)' : 'var(--border-rgba-1)', color: currentPage === 1 ? 'var(--text-muted)' : 'var(--text-secondary)', cursor: currentPage === 1 ? 'default' : 'pointer' }}
                    >&#8249; {t('prev', 'Prev')}</button>
                    {getPages().map((p, i) => p === '...' ? (
                      <span key={`e${i}`} style={{ color: 'var(--text-muted)', fontWeight: 800, padding: '0 4px' }}>...</span>
                    ) : (
                      <button key={p} onClick={() => setCurrentPage(p)}
                        style={{ ...btn, backgroundColor: currentPage === p ? '#0ea5e9' : 'var(--border-rgba-1)', color: currentPage === p ? 'white' : 'var(--text-secondary)' }}
                      >{p}</button>
                    ))}
                    <button disabled={currentPage === totalPages} onClick={() => setCurrentPage(currentPage + 1)}
                      style={{ ...btn, padding: '0 10px', backgroundColor: currentPage === totalPages ? 'var(--border-rgba-05)' : 'var(--border-rgba-1)', color: currentPage === totalPages ? 'var(--text-muted)' : 'var(--text-secondary)', cursor: currentPage === totalPages ? 'default' : 'pointer' }}
                    >{t('next', 'Next')} &#8250;</button>
                  </div>
                );
              })()}
            </div>
          </div>

          {/* Floating Bottom Cart Bar for Mobile */}
          {isMobile && orderItems.length > 0 && !isMobileCartOpen && (
            <div 
              onClick={() => setIsMobileCartOpen(true)}
              style={{
                position: 'absolute',
                bottom: '16px',
                left: '16px',
                right: '16px',
                backgroundColor: '#0ea5e9',
                borderRadius: '20px',
                padding: '12px 18px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                boxShadow: '0 10px 30px rgba(14, 165, 233, 0.5)',
                cursor: 'pointer',
                zIndex: 50
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={{ width: '36px', height: '36px', borderRadius: '12px', backgroundColor: 'rgba(255, 255, 255, 0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ffffff' }}>
                  <ShoppingBag size={18} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  <span style={{ fontSize: '10px', fontWeight: 800, color: 'rgba(255, 255, 255, 0.8)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    {orderItems.reduce((acc, i) => acc + i.quantity, 0)} {t('items_added', 'Items Added')}
                  </span>
                  <span style={{ fontSize: '18px', fontWeight: 1000, color: '#ffffff' }}>
                    ₹{orderCalculations.grandTotal.toFixed(2)}
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', backgroundColor: 'rgba(255, 255, 255, 0.25)', padding: '8px 14px', borderRadius: '12px', color: '#ffffff', fontWeight: 900, fontSize: '12px' }}>
                <span>{t('view_cart', 'VIEW CART')}</span>
                <ChevronUp size={16} />
              </div>
            </div>
          )}

          {/* Mobile Cart Bottom Sheet Drawer */}
          {isMobile && isMobileCartOpen && (
            <div 
              style={{
                position: 'absolute',
                inset: 0,
                backgroundColor: 'rgba(0, 0, 0, 0.8)',
                backdropFilter: 'blur(8px)',
                zIndex: 200,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'flex-end'
              }}
              onClick={() => setIsMobileCartOpen(false)}
            >
              <div 
                onClick={(e) => e.stopPropagation()}
                style={{
                  width: '100%',
                  height: '90vh',
                  backgroundColor: 'var(--bg-base)',
                  borderTopLeftRadius: '24px',
                  borderTopRightRadius: '24px',
                  display: 'flex',
                  flexDirection: 'column',
                  overflow: 'hidden',
                  boxShadow: '0 -20px 50px rgba(0,0,0,0.35)',
                  border: '1px solid var(--border-color)'
                }}
              >
                {/* Drawer Header */}
                <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'var(--bg-card)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Receipt size={16} color="#0ea5e9" />
                    <h3 style={{ fontSize: '15px', fontWeight: 900, color: 'var(--text-primary)', margin: 0 }}>{t('active_selection', 'Active Selection')} ({orderItems.length})</h3>
                  </div>
                  <button 
                    onClick={() => setIsMobileCartOpen(false)}
                    style={{ width: '28px', height: '28px', borderRadius: '50%', backgroundColor: 'var(--bg-base)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                  >
                    <ChevronDown size={16} />
                  </button>
                </div>

                {/* Drawer Cart List - Compact to fit 6+ items easily */}
                <div style={{ flex: 1, overflowY: 'auto', padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {orderItems.map(item => (
                    <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', backgroundColor: 'var(--bg-card)', borderRadius: '12px', border: '1px solid var(--border-color)' }}>
                      <div style={{ flex: 1, minWidth: 0, paddingRight: '8px' }}>
                        <div style={{ color: 'var(--text-primary)', fontWeight: 800, fontSize: '13px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.item_number ? `#${item.item_number} ` : ''}{getResolvedItemName(item)}</div>
                        <div style={{ color: '#10b981', fontSize: '11px', fontWeight: 800, marginTop: '1px' }}>
                           ₹{Math.round(item.price * item.quantity)} {item.quantity > 1 && <span style={{ color: 'var(--text-muted)', fontSize: '9px' }}>(₹{Math.round(item.price)} each)</span>}
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <button 
                          onClick={() => updateQuantity(item.id, -1)} 
                          style={{ border: '1px solid var(--border-color)', width: '26px', height: '26px', borderRadius: '50%', backgroundColor: 'var(--bg-base)', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                        >
                          <Minus size={11} />
                        </button>
                        <span style={{ color: 'var(--text-primary)', fontWeight: 900, fontSize: '13px', minWidth: '14px', textAlign: 'center' }}>{item.quantity}</span>
                        <button 
                          onClick={() => updateQuantity(item.id, 1)} 
                          style={{ border: '1px solid var(--border-color)', width: '26px', height: '26px', borderRadius: '50%', backgroundColor: 'var(--bg-base)', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                        >
                          <Plus size={11} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Drawer Cart Footer - Compact Bottom Section */}
                <div style={{ padding: '10px 16px', backgroundColor: 'var(--bg-card)', borderTop: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ color: 'var(--text-muted)', fontSize: '10px', fontWeight: 900, textTransform: 'uppercase' }}>{t('loyalty_discount', 'DISCOUNT')}</span>
                      <div style={{ display: 'inline-flex', borderRadius: '4px', overflow: 'hidden', border: '1px solid var(--border-color)' }}>
                        <button
                          type="button"
                          onClick={() => setDiscountType('percentage')}
                          style={{
                            padding: '1px 6px',
                            fontSize: '10px',
                            fontWeight: 900,
                            border: 'none',
                            cursor: 'pointer',
                            backgroundColor: discountType === 'percentage' ? '#0ea5e9' : 'var(--bg-base)',
                            color: discountType === 'percentage' ? '#ffffff' : 'var(--text-secondary)'
                          }}
                        >
                          %
                        </button>
                        <button
                          type="button"
                          onClick={() => setDiscountType('amount')}
                          style={{
                            padding: '1px 6px',
                            fontSize: '10px',
                            fontWeight: 900,
                            border: 'none',
                            cursor: 'pointer',
                            backgroundColor: discountType === 'amount' ? '#0ea5e9' : 'var(--bg-base)',
                            color: discountType === 'amount' ? '#ffffff' : 'var(--text-secondary)'
                          }}
                        >
                          ₹
                        </button>
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                      {discountType === 'amount' && <span style={{ color: '#0ea5e9', fontSize: '11px', fontWeight: 900 }}>₹</span>}
                      <input 
                         type="number" 
                         min="0"
                         max={discountType === 'percentage' ? 100 : undefined}
                         step="any"
                         placeholder="0"
                         value={discount} 
                         onFocus={e => e.target.select()}
                         onChange={e => {
                           const val = e.target.value;
                           if (val === '') {
                             setDiscount('');
                           } else {
                             if (discountType === 'percentage') {
                               const num = Math.max(0, Math.min(100, Number(val)));
                               setDiscount(isNaN(num) ? '' : String(num));
                             } else {
                               const num = Math.max(0, Number(val));
                               setDiscount(isNaN(num) ? '' : String(num));
                             }
                           }
                         }} 
                         style={{ width: discountType === 'amount' ? '60px' : '42px', backgroundColor: 'var(--bg-base)', border: 'none', borderBottom: '2px solid #0ea5e9', borderRadius: '6px 6px 0 0', padding: '2px 4px', color: 'var(--text-primary)', textAlign: 'center', fontWeight: 900, outline: 'none', fontSize: '12px' }} 
                      />
                      {discountType === 'percentage' && <span style={{ color: '#0ea5e9', fontSize: '11px', fontWeight: 900 }}>%</span>}
                    </div>
                  </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '15px', fontWeight: 900, color: 'var(--text-primary)' }}>{t('final_due', 'Final Due')}</span>
                    <span style={{ color: '#10b981', fontSize: '18px', fontWeight: 1000 }}>₹{orderCalculations.grandTotal.toFixed(2)}</span>
                  </div>

                  {showKotButton ? (
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button disabled={orderItems.length === 0} onClick={sendToKitchen} style={{ flex: 1, padding: '11px 6px', borderRadius: '12px', backgroundColor: '#f59e0b', color: '#ffffff', border: 'none', fontWeight: 900, fontSize: '12px', cursor: 'pointer' }}>{t('print_kot', 'PRINT KOT')}</button>
                      <button disabled={orderItems.length === 0} onClick={generateBill} style={{ flex: 1, padding: '11px 6px', borderRadius: '12px', backgroundColor: '#0ea5e9', color: '#ffffff', border: 'none', fontWeight: 900, fontSize: '12px', cursor: 'pointer' }}>{t('settle_bill', 'SETTLE BILL')}</button>
                    </div>
                  ) : (
                    <button disabled={orderItems.length === 0} onClick={generateBill} style={{ width: '100%', padding: '11px', borderRadius: '12px', backgroundColor: '#0ea5e9', color: '#ffffff', border: 'none', fontWeight: 900, fontSize: '13px', cursor: 'pointer' }}>{t('settle_transaction', 'SETTLE TRANSACTION')}</button>
                  )}

                  {(cancelOrdersEnabled && (table.active_order_id || orderItems.length > 0)) && (
                    <button 
                      type="button" 
                      onClick={() => setShowCancelConfirmModal(true)} 
                      style={{ width: '100%', padding: '11px', borderRadius: '12px', backgroundColor: 'rgba(239, 68, 68, 0.15)', color: '#f87171', border: '1px solid rgba(239, 68, 68, 0.3)', fontWeight: 900, fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', marginTop: '6px' }}
                    >
                      <Ban size={15} /> {t('cancel_order', 'CANCEL ORDER / CLEAR TABLE')}
                    </button>
                  )}
              </div>
            </div>
          </div>
        )}

        {/* Right Panel: Desktop Active Selection Cart */}
          {!isMobile && (
            <div className="order-modal-cart" style={{ width: '400px', backgroundColor: 'var(--bg-base)', display: 'flex', flexDirection: 'column', height: '100%' }}>
              
              {/* Active Selection Header */}
              <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', gap: '10px' }}>
                 <div style={{ width: '26px', height: '26px', borderRadius: '8px', backgroundColor: 'rgba(14, 165, 233, 0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0ea5e9' }}>
                    <Receipt size={15} />
                 </div>
                 <h3 style={{ fontSize: '15px', fontWeight: 900, color: 'var(--text-primary)', margin: 0 }}>
                   {t('active_selection', 'Active Selection')} ({orderItems.length})
                 </h3>
              </div>
 
              {/* Cart Items List */}
              <div style={{ flex: 1, overflowY: 'auto', padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: '8px', minHeight: 0 }}>
                {orderItems.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '30px 20px', color: 'var(--text-muted)', fontSize: '12px', fontStyle: 'italic' }}>
                    No items selected yet. Tap items on the left to add.
                  </div>
                ) : (
                  orderItems.map(item => (
                    <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', backgroundColor: 'var(--bg-card)', borderRadius: '12px', border: '1px solid var(--border-color)' }}>
                      <div style={{ flex: 1, minWidth: 0, paddingRight: '8px' }}>
                        <div style={{ color: 'var(--text-primary)', fontWeight: 800, fontSize: '13px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.item_number ? `#${item.item_number} ` : ''}{getResolvedItemName(item)}</div>
                        <div style={{ color: '#10b981', fontSize: '12px', fontWeight: 900, marginTop: '1px' }}>
                          ₹{item.price}
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', backgroundColor: 'var(--bg-base)', borderRadius: '10px', padding: '2px', border: '1px solid var(--border-color)' }}>
                          <button onClick={() => updateQuantity(item.id, -1, item.menu_item_id)} style={{ width: '24px', height: '24px', border: 'none', backgroundColor: 'transparent', color: 'var(--text-primary)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Minus size={12} /></button>
                          <span style={{ width: '24px', textAlign: 'center', fontWeight: 900, color: 'var(--text-primary)', fontSize: '13px' }}>{item.quantity}</span>
                          <button onClick={() => updateQuantity(item.id, 1, item.menu_item_id)} style={{ width: '24px', height: '24px', border: 'none', backgroundColor: 'transparent', color: 'var(--text-primary)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Plus size={12} /></button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Desktop Active Selection Actions Footer */}
              <div style={{ padding: '12px 16px', borderTop: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: 'var(--text-muted)', fontSize: '12px', fontWeight: 700 }}>{t('subtotal', 'Subtotal')}</span>
                  <span style={{ color: 'var(--text-primary)', fontWeight: 900, fontSize: '14px' }}>₹{orderCalculations.subtotal.toFixed(2)}</span>
                </div>
                
                {orderCalculations.gstRate > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: 'var(--text-muted)', fontSize: '12px', fontWeight: 700 }}>{t('gst', 'GST')} ({orderCalculations.gstRate}%)</span>
                    <span style={{ color: 'var(--text-primary)', fontWeight: 900, fontSize: '14px' }}>₹{orderCalculations.gstAmount.toFixed(2)}</span>
                  </div>
                )}

                {orderCalculations.cgstRate > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: 'var(--text-muted)', fontSize: '12px', fontWeight: 700 }}>{t('cgst', 'CGST')} ({orderCalculations.cgstRate}%)</span>
                    <span style={{ color: 'var(--text-primary)', fontWeight: 900, fontSize: '14px' }}>₹{orderCalculations.cgstAmount.toFixed(2)}</span>
                  </div>
                )}

                {orderCalculations.sgstRate > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: 'var(--text-muted)', fontSize: '12px', fontWeight: 700 }}>{t('sgst', 'SGST')} ({orderCalculations.sgstRate}%)</span>
                    <span style={{ color: 'var(--text-primary)', fontWeight: 900, fontSize: '14px' }}>₹{orderCalculations.sgstAmount.toFixed(2)}</span>
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ color: 'var(--text-muted)', fontSize: '11px', fontWeight: 800 }}>{t('loyalty_discount', 'DISCOUNT')}</span>
                    <div style={{ display: 'inline-flex', borderRadius: '4px', overflow: 'hidden', border: '1px solid var(--bg-border)' }}>
                      <button
                        type="button"
                        onClick={() => setDiscountType('percentage')}
                        style={{
                          padding: '1px 6px',
                          fontSize: '10px',
                          fontWeight: 900,
                          border: 'none',
                          cursor: 'pointer',
                          backgroundColor: discountType === 'percentage' ? '#0ea5e9' : 'transparent',
                          color: discountType === 'percentage' ? '#ffffff' : 'var(--text-muted)'
                        }}
                      >
                        %
                      </button>
                      <button
                        type="button"
                        onClick={() => setDiscountType('amount')}
                        style={{
                          padding: '1px 6px',
                          fontSize: '10px',
                          fontWeight: 900,
                          border: 'none',
                          cursor: 'pointer',
                          backgroundColor: discountType === 'amount' ? '#0ea5e9' : 'transparent',
                          color: discountType === 'amount' ? '#ffffff' : 'var(--text-muted)'
                        }}
                      >
                        ₹
                      </button>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                    {discountType === 'amount' && <span style={{ color: '#0ea5e9', fontSize: '11px', fontWeight: 900 }}>₹</span>}
                    <input 
                      type="number" 
                      min="0"
                      max={discountType === 'percentage' ? 100 : undefined}
                      step="any"
                      placeholder="0"
                      value={discount} 
                      onFocus={e => e.target.select()}
                      onChange={e => {
                        const val = e.target.value;
                        if (val === '') {
                          setDiscount('');
                        } else {
                          if (discountType === 'percentage') {
                            const num = Math.max(0, Math.min(100, Number(val)));
                            setDiscount(isNaN(num) ? '' : String(num));
                          } else {
                            const num = Math.max(0, Number(val));
                            setDiscount(isNaN(num) ? '' : String(num));
                          }
                        }
                      }} 
                      style={{ width: discountType === 'amount' ? '60px' : '45px', backgroundColor: 'var(--bg-base)', border: '1px solid var(--bg-border)', color: 'var(--text-primary)', textAlign: 'center', fontWeight: 900, outline: 'none', fontSize: '12px', borderRadius: '6px', padding: '2px 4px' }} 
                    />
                    {discountType === 'percentage' && <span style={{ color: '#0ea5e9', fontSize: '11px', fontWeight: 900 }}>%</span>}
                  </div>
                </div>

                {orderCalculations.roundOff > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: 'var(--text-muted)', fontSize: '12px', fontWeight: 700 }}>{t('round_off', 'Round Off')}</span>
                    <span style={{ color: '#10b981', fontWeight: 900, fontSize: '14px' }}>+₹{orderCalculations.roundOff.toFixed(2)}</span>
                  </div>
                )}

                <div style={{ height: '1px', backgroundColor: 'var(--border-color)' }}></div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '15px', fontWeight: 900, color: 'var(--text-primary)' }}>{t('final_due', 'Grand Total')}</span>
                  <span style={{ color: '#10b981', fontSize: '18px', fontWeight: 1000 }}>₹{orderCalculations.grandTotal.toFixed(2)}</span>
                </div>

                {showKotButton ? (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <button 
                      disabled={orderItems.length === 0} 
                      onClick={sendToKitchen} 
                      style={{ 
                        padding: '10px 6px', 
                        borderRadius: '10px', 
                        backgroundColor: '#f59e0b', 
                        color: '#ffffff', 
                        border: 'none', 
                        fontWeight: 900, 
                        fontSize: '11px', 
                        cursor: 'pointer', 
                        opacity: orderItems.length === 0 ? 0.3 : 1, 
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis'
                      }}
                    >
                      {t('print_kot', 'PRINT KOT')}
                    </button>
                    <button 
                      disabled={orderItems.length === 0} 
                      onClick={generateBill} 
                      style={{ 
                        padding: '10px 6px', 
                        borderRadius: '10px', 
                        backgroundColor: '#0ea5e9', 
                        color: '#ffffff', 
                        border: 'none', 
                        fontWeight: 900, 
                        fontSize: '11px', 
                        cursor: 'pointer', 
                        opacity: orderItems.length === 0 ? 0.3 : 1, 
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis'
                      }}
                    >
                      {t('settle_bill', 'SETTLE BILL')}
                    </button>
                  </div>
                ) : (
                  <button 
                    disabled={orderItems.length === 0} 
                    onClick={generateBill} 
                    style={{ 
                      width: '100%', 
                      padding: '10px 6px', 
                      borderRadius: '10px', 
                      backgroundColor: '#0ea5e9', 
                      color: '#ffffff', 
                      border: 'none', 
                      fontWeight: 900, 
                      fontSize: '12px', 
                      cursor: 'pointer', 
                      opacity: orderItems.length === 0 ? 0.3 : 1
                    }}
                  >
                    {t('settle_bill', 'SETTLE BILL')}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bill & Settlement Modal */}
      {showBill && billData && (
        <div className="bill-modal-overlay" style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.85)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', backdropFilter: 'blur(10px)' }}>
          <div className="bill-container" style={{ width: '100%', maxWidth: '850px', maxHeight: '90vh', backgroundColor: 'var(--bg-card)', borderRadius: '32px', overflow: 'hidden', display: 'flex', flexDirection: 'column', boxShadow: '0 50px 100px -20px rgba(0,0,0,0.8)', border: '1px solid var(--border-color)', position: 'relative' }}>
            <div className="bill-topbar" style={{ padding: '12px 16px', borderBottom: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'var(--bg-card)', flexShrink: 0, zIndex: 20 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                <Receipt size={16} color="#0ea5e9" style={{ flexShrink: 0 }} />
                <h3 style={{ fontSize: '15px', fontWeight: 900, color: 'var(--text-primary)', margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t('settle_transaction', 'Settle Transaction')}</h3>
              </div>
              {!billData.is_paid && !isSuccess && (
                <button
                  type="button"
                  onClick={rollbackBill}
                  style={{ padding: '6px 12px', borderRadius: '16px', backgroundColor: 'var(--border-rgba-05)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', fontSize: '12px', fontWeight: 800, letterSpacing: '0.02em', flexShrink: 0 }}
                >
                  {t('back', 'Back')}
                </button>
              )}
            </div>
            <div className="bill-body" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: isMobile ? 'column' : 'row', overflow: 'hidden', position: 'relative' }}>
             <div className="bill-preview-scroll" style={{ flex: 1, padding: '32px', borderRight: isMobile ? 'none' : '1px solid var(--border-color)', backgroundColor: billData.is_paid ? '#10b981' : 'var(--bg-card)', transition: 'all 0.6s', overflowY: 'auto', position: 'relative' }}>

                {isSuccess && (
                   <div style={{ position: 'absolute', inset: 0, backgroundColor: '#10b981', zIndex: 100, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', animation: 'fadeIn 0.3s ease-out' }}>
                      <div style={{ width: '100px', height: '100px', borderRadius: '50%', backgroundColor: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#10b981', marginBottom: '20px', boxShadow: '0 20px 40px rgba(0,0,0,0.1)' }}>
                         <CheckCircle size={64} strokeWidth={3} />
                      </div>
                      <h2 style={{ fontSize: '28px', fontWeight: 1000, color: '#ffffff', margin: 0 }}>Transaction Complete</h2>
                      <p style={{ fontSize: '15px', color: 'rgba(255,255,255,0.8)', marginTop: '8px', fontWeight: 800 }}>Redirecting...</p>
                   </div>
                )}
                {!!billData.is_paid && !isSuccess && (
                   <div style={{ position: 'absolute', top: '10%', left: '50%', transform: 'translateX(-50%)', zIndex: 10 }}>
                      <div style={{ backgroundColor: '#ffffff', padding: '20px', borderRadius: '50%', boxShadow: '0 20px 40px rgba(0,0,0,0.2)' }}>
                         <CheckCircle size={80} color="#10b981" />
                      </div>
                   </div>
                )}
                 <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', marginBottom: '20px', opacity: billData.is_paid ? 0.3 : 1 }}>
                    <div style={{ backgroundColor: 'rgba(14, 165, 233, 0.15)', border: '1px solid #0ea5e9', color: billData.is_paid ? '#ffffff' : 'var(--text-primary)', padding: '6px 12px', borderRadius: '20px', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: 900, textTransform: 'uppercase', zIndex: 5 }}>
                      <Receipt size={14} color="#0ea5e9" />
                      <span>{t('finalized_bill', 'FINALIZED BILL')}</span>
                    </div>
                    <h1 style={{ margin: 0, fontWeight: 950, fontSize: '24px', color: billData.is_paid ? '#ffffff' : 'var(--text-primary)', textAlign: 'center' }}>{(billData.hotel_name || user?.hotel_name || '').toUpperCase()}</h1>
                    <div style={{ color: billData.is_paid ? 'rgba(255,255,255,0.7)' : 'var(--text-secondary)', fontWeight: 800, fontSize: '13px', textAlign: 'center' }}>{billData.hotel_location}</div>
                 </div>
                
                <div style={{ borderTop: '2px dashed var(--border-color)', borderBottom: '2px dashed var(--border-color)', padding: '14px 0', marginBottom: '20px' }}>
                   <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 900, color: billData.is_paid ? '#ffffff' : 'var(--text-primary)' }}>
                      <span>{t('table_no', 'TABLE NO')}: {table.table_numberByFloor || table.table_number}</span>
                      <span>{t('bill_no', 'BILL NO')}: #{billData.bill_number || billData.id}</span>
                   </div>
                   <div style={{ fontSize: '12px', color: billData.is_paid ? 'rgba(255,255,255,0.5)' : 'var(--text-muted)' }}>{t('date_label', 'DATE')}: {new Date().toLocaleDateString()} {new Date().toLocaleTimeString()}</div>
                </div>
 
                <div style={{ marginBottom: '20px' }}>
                   <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 60px 30px 70px' : '1fr 80px 60px 100px', borderBottom: '1px dashed var(--border-color)', paddingBottom: '6px', marginBottom: '10px', fontSize: '11px', fontWeight: 900, color: billData.is_paid ? 'rgba(255,255,255,0.7)' : 'var(--text-muted)' }}>
                      <span>{t('item', 'Item')}</span><span style={{ textAlign: 'right' }}>{t('price', 'Price')}</span><span style={{ textAlign: 'right' }}>{t('qty', 'Qty')}</span><span style={{ textAlign: 'right' }}>{t('total', 'Total')}</span>
                   </div>
                   {billData.items.map((i, idx) => (
                      <div key={idx} style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 60px 30px 70px' : '1fr 80px 60px 100px', fontSize: isMobile ? '12px' : '14px', fontWeight: 800, marginBottom: '6px', color: billData.is_paid ? '#ffffff' : 'var(--text-primary)' }}>
                        <span style={{ paddingRight: '8px' }}>{getResolvedItemName(i)}</span><span style={{ textAlign: 'right' }}>₹{Math.round(i.price)}</span><span style={{ textAlign: 'right' }}>{i.quantity}</span><span style={{ textAlign: 'right' }}>₹{(i.price * i.quantity).toFixed(2)}</span>
                      </div>
                   ))}
                </div>
 
                <div style={{ borderTop: '1px dashed var(--border-color)', paddingTop: '14px', display: 'flex', flexDirection: 'column', gap: '6px', color: billData.is_paid ? 'rgba(255,255,255,0.8)' : 'var(--text-secondary)' }}>
                   {((parseFloat(billData.gst || 0) > 0) || (parseFloat(billData.cgst || 0) > 0) || (parseFloat(billData.sgst || 0) > 0) || (parseFloat(billData.discount_percentage || 0) > 0) || (parseFloat(billData.round_off || billData.roundOff || 0) > 0) || Math.abs(parseFloat(billData.subtotal || billData.total_amount || 0) - parseFloat(billData.final_amount || 0)) > 0.01) && (
                     <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 800 }}><span>{t('subtotal', 'SUBTOTAL')}</span><span>₹{parseFloat(billData.subtotal || billData.total_amount || 0).toFixed(2)}</span></div>
                   )}
                   {parseFloat(billData.gst || 0) > 0 && (
                     <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 800 }}><span>{t('gst', 'GST')} {billData.gst_percentage ? `(${billData.gst_percentage}%)` : ''}</span><span>₹{parseFloat(billData.gst).toFixed(2)}</span></div>
                   )}
                   {parseFloat(billData.cgst || 0) > 0 && (
                     <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 800 }}><span>{t('cgst', 'CGST')} {billData.cgst_percentage ? `(${billData.cgst_percentage}%)` : ''}</span><span>₹{parseFloat(billData.cgst).toFixed(2)}</span></div>
                   )}
                   {parseFloat(billData.sgst || 0) > 0 && (
                     <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 800 }}><span>{t('sgst', 'SGST')} {billData.sgst_percentage ? `(${billData.sgst_percentage}%)` : ''}</span><span>₹{parseFloat(billData.sgst).toFixed(2)}</span></div>
                   )}
                   {((parseFloat(billData.discount_percentage || 0) > 0) || (parseFloat(billData.discount_amount || 0) > 0)) && (
                     <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 800, color: '#f59e0b' }}>
                       <span>{t('loyalty_discount', 'DISCOUNT')} {billData.discount_type === 'amount' ? '(₹)' : `(${parseFloat(billData.discount_percentage)}%)`}</span>
                       <span>-₹{parseFloat(billData.discount_amount !== undefined && billData.discount_amount !== null ? billData.discount_amount : ((parseFloat(billData.subtotal || 0) + parseFloat(billData.gst || 0) + parseFloat(billData.cgst || 0) + parseFloat(billData.sgst || 0)) * (parseFloat(billData.discount_percentage || 0) / 100))).toFixed(2)}</span>
                     </div>
                   )}
                   {parseFloat(billData.round_off || billData.roundOff || 0) > 0 && (
                     <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 800, color: '#10b981' }}>
                       <span>{t('round_off', 'ROUND OFF')}</span>
                       <span>+₹{parseFloat(billData.round_off || billData.roundOff).toFixed(2)}</span>
                     </div>
                   )}
                   <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '32px', fontWeight: 1000, color: '#10b981', borderTop: '2px double var(--border-color)', marginTop: '10px', paddingTop: '10px' }}><span>{t('total', 'TOTAL')}</span><span>₹{parseFloat(billData.final_amount).toFixed(2)}</span></div>
                </div>

                 {!billData.is_paid && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', margin: '20px 0 10px 0' }}>
                      <ChevronsDown size={28} style={{ animation: 'bounce 1.5s infinite', opacity: 0.8 }} />
                    </div>
                 )}

                 <div style={{ marginTop: '16px' }}>
                  {!billData.is_paid ? (
                    <button onClick={rollbackBill} className="btn-modify-invoice" style={{ width: '100%', padding: '16px', borderRadius: '16px', border: '1px solid #475569', backgroundColor: '#334155', color: '#ffffff', fontWeight: 900, cursor: 'pointer', boxShadow: '0 4px 12px rgba(0, 0, 0, 0.2)', transition: 'background-color 0.2s' }}>{t('modify_invoice', 'MODIFY INVOICE')}</button>
                  ) : (
                    <div style={{ textAlign: 'center', padding: '16px', backgroundColor: 'rgba(16, 185, 129, 0.1)', borderRadius: '16px', color: '#10b981', fontWeight: 950, fontSize: '18px' }}>{t('successfully_settled', 'SUCCESSFULLY SETTLED')}</div>
                  )}
                </div>
              </div>

              {/* Settlement Right Side */}
              <div style={{ width: isMobile ? '100%' : '340px', padding: isMobile ? '20px' : '28px', backgroundColor: 'var(--bg-base)', display: 'flex', flexDirection: 'column', gap: '16px', overflowY: 'auto', borderTop: isMobile ? '1px solid var(--border-color)' : 'none' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                      {!billData.is_paid && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                          
                          {/* Payment Method Section */}
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            <label style={{ fontSize: '11px', fontWeight: 900, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                              {t('payment_method', 'PAYMENT METHOD')}
                            </label>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
                              <button 
                                type="button"
                                onClick={() => setSelectedPaymentMethod('cash')} 
                                style={{ 
                                  padding: '10px 2px', 
                                  backgroundColor: selectedPaymentMethod === 'cash' ? '#10b981' : 'var(--bg-card)', 
                                  color: selectedPaymentMethod === 'cash' ? '#ffffff' : 'var(--text-secondary)', 
                                  border: selectedPaymentMethod === 'cash' ? 'none' : '1px solid var(--border-color)', 
                                  borderRadius: '10px', 
                                  fontWeight: 900, 
                                  cursor: 'pointer', 
                                  fontSize: '11px', 
                                  textTransform: 'uppercase', 
                                  transition: 'all 0.2s',
                                  whiteSpace: 'nowrap'
                                }}
                              >
                                {t('cash', 'Cash')}
                              </button>
                              <button 
                                type="button"
                                onClick={() => setSelectedPaymentMethod('upi')} 
                                style={{ 
                                  padding: '10px 2px', 
                                  backgroundColor: selectedPaymentMethod === 'upi' ? '#0ea5e9' : 'var(--bg-card)', 
                                  color: selectedPaymentMethod === 'upi' ? '#ffffff' : 'var(--text-secondary)', 
                                  border: selectedPaymentMethod === 'upi' ? 'none' : '1px solid var(--border-color)', 
                                  borderRadius: '10px', 
                                  fontWeight: 900, 
                                  cursor: 'pointer', 
                                  fontSize: '11px', 
                                  textTransform: 'uppercase', 
                                  transition: 'all 0.2s',
                                  whiteSpace: 'nowrap'
                                }}
                              >
                                {t('online', 'Online')}
                              </button>
                              <button 
                                type="button"
                                onClick={() => {
                                  setSelectedPaymentMethod('partial');
                                  if (!partialCashAmount && !partialOnlineAmount) {
                                    const tot = parseFloat(billData?.final_amount || 0);
                                    const half = Math.floor(tot / 2);
                                    setPartialCashAmount(String(half));
                                    setPartialOnlineAmount(String(Math.round((tot - half) * 100) / 100));
                                  }
                                }} 
                                style={{ 
                                  padding: '10px 2px', 
                                  backgroundColor: selectedPaymentMethod === 'partial' ? '#8b5cf6' : 'var(--bg-card)', 
                                  color: selectedPaymentMethod === 'partial' ? '#ffffff' : 'var(--text-secondary)', 
                                  border: selectedPaymentMethod === 'partial' ? 'none' : '1px solid var(--border-color)', 
                                  borderRadius: '10px', 
                                  fontWeight: 900, 
                                  cursor: 'pointer', 
                                  fontSize: '11px', 
                                  textTransform: 'uppercase', 
                                  transition: 'all 0.2s',
                                  whiteSpace: 'nowrap'
                                }}
                              >
                                {t('partial', 'Partial')}
                              </button>
                              <button 
                                type="button"
                                onClick={() => setSelectedPaymentMethod('credit')} 
                                style={{ 
                                  padding: '10px 2px', 
                                  backgroundColor: selectedPaymentMethod === 'credit' ? '#f59e0b' : 'var(--bg-card)', 
                                  color: selectedPaymentMethod === 'credit' ? '#ffffff' : 'var(--text-secondary)', 
                                  border: selectedPaymentMethod === 'credit' ? 'none' : '1px solid var(--border-color)', 
                                  borderRadius: '10px', 
                                  fontWeight: 900, 
                                  cursor: 'pointer', 
                                  fontSize: '11px', 
                                  textTransform: 'uppercase', 
                                  transition: 'all 0.2s',
                                  whiteSpace: 'nowrap'
                                }}
                              >
                                {t('credit', 'Credit')}
                              </button>
                            </div>
                          </div>

                          {/* Food Delivery Partner Section (Only for Online Counter!) */}
                          {isOnlineCounter && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '8px', borderTop: '1px solid var(--border-color)' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <label style={{ fontSize: '11px', fontWeight: 900, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                  FOOD DELIVERY SERVICE (OPTIONAL)
                                </label>
                                {selectedDeliveryPartner && (
                                  <button 
                                    type="button" 
                                    onClick={() => setSelectedDeliveryPartner('')} 
                                    style={{ background: 'none', border: 'none', color: '#f43f5e', fontSize: '11px', fontWeight: 800, cursor: 'pointer', padding: 0 }}
                                  >
                                    Clear
                                  </button>
                                )}
                              </div>

                              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                {customDeliveryPartners.map(partner => {
                                  const isSelected = selectedDeliveryPartner === partner;
                                  return (
                                    <div 
                                      key={partner}
                                      style={{ 
                                        display: 'inline-flex', 
                                        alignItems: 'center', 
                                        gap: '6px',
                                        padding: '8px 10px', 
                                        backgroundColor: isSelected ? (partner === 'Zomato' ? '#e11d48' : partner === 'Swiggy' ? '#ea580c' : '#8b5cf6') : 'var(--bg-card)', 
                                        color: isSelected ? '#ffffff' : 'var(--text-primary)', 
                                        border: isSelected ? 'none' : '1px solid var(--border-color)', 
                                        borderRadius: '12px', 
                                        fontWeight: 900, 
                                        fontSize: '12px',
                                        transition: 'all 0.2s'
                                      }}
                                    >
                                      <span 
                                        onClick={() => setSelectedDeliveryPartner(isSelected ? '' : partner)}
                                        style={{ cursor: 'pointer', textTransform: 'uppercase' }}
                                      >
                                        {partner}
                                      </span>
                                      <button 
                                        type="button" 
                                        title={`Rename ${partner}`}
                                        onClick={(e) => { e.stopPropagation(); handleRenamePartner(partner); }}
                                        style={{ background: 'none', border: 'none', color: isSelected ? 'rgba(255,255,255,0.9)' : 'var(--text-muted)', cursor: 'pointer', padding: '1px', display: 'flex', alignItems: 'center' }}
                                      >
                                        <Edit2 size={12} />
                                      </button>
                                      <button 
                                        type="button" 
                                        title={`Delete ${partner}`}
                                        onClick={(e) => { e.stopPropagation(); handleDeletePartner(partner); }}
                                        style={{ background: 'none', border: 'none', color: isSelected ? 'rgba(255,255,255,0.9)' : '#ef4444', cursor: 'pointer', padding: '1px', display: 'flex', alignItems: 'center' }}
                                      >
                                        <Trash2 size={12} />
                                      </button>
                                    </div>
                                  );
                                })}
                              </div>

                              {!showAddPartnerInput ? (
                                <button 
                                  type="button" 
                                  onClick={() => setShowAddPartnerInput(true)} 
                                  style={{ background: 'none', border: 'none', color: '#a855f7', fontSize: '12px', fontWeight: 800, cursor: 'pointer', textAlign: 'left', marginTop: '2px', padding: '2px 0' }}
                                >
                                  + Add Food Delivery Service
                                </button>
                              ) : (
                                <div style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
                                  <input 
                                    type="text" 
                                    placeholder="Partner Name (e.g. UberEats)" 
                                    value={newPartnerName}
                                    onChange={e => setNewPartnerName(e.target.value)}
                                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleAddDeliveryPartner(); } }}
                                    style={{ flex: 1, padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '12px', outline: 'none' }}
                                  />
                                  <button type="button" onClick={handleAddDeliveryPartner} style={{ padding: '8px 12px', borderRadius: '8px', backgroundColor: '#a855f7', color: 'white', border: 'none', fontWeight: 800, fontSize: '12px', cursor: 'pointer' }}>Add</button>
                                  <button type="button" onClick={() => setShowAddPartnerInput(false)} style={{ padding: '8px', borderRadius: '8px', backgroundColor: 'var(--bg-border)', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}><X size={14} /></button>
                                </div>
                              )}
                            </div>
                          )}
  
                          {selectedPaymentMethod === 'partial' && (
                            <div style={{
                              backgroundColor: 'var(--bg-card)',
                              borderRadius: '16px',
                              padding: '16px',
                              border: '1.5px solid #8b5cf6',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '12px',
                              boxShadow: '0 4px 16px rgba(139,92,246,0.1)'
                            }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ fontSize: '11px', fontWeight: 900, color: '#8b5cf6', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                  {t('partial_payment', 'Partial Payment')}
                                </span>
                                <span style={{ fontSize: '12px', fontWeight: 900, color: 'var(--text-primary)' }}>
                                  {t('bill_total', 'Bill Total')}: ₹{parseFloat(billData?.final_amount || 0).toFixed(2)}
                                </span>
                              </div>

                              {/* Quick Split Buttons */}
                              <div style={{ display: 'flex', gap: '8px' }}>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const tot = parseFloat(billData?.final_amount || 0);
                                    const half = Math.floor(tot / 2);
                                    setPartialCashAmount(String(half));
                                    setPartialOnlineAmount(String(Math.round((tot - half) * 100) / 100));
                                  }}
                                  style={{
                                    flex: 1,
                                    padding: '6px 8px',
                                    borderRadius: '8px',
                                    backgroundColor: 'rgba(139,92,246,0.12)',
                                    color: '#8b5cf6',
                                    border: '1px solid rgba(139,92,246,0.3)',
                                    fontSize: '11px',
                                    fontWeight: 800,
                                    cursor: 'pointer'
                                  }}
                                >
                                  ⚡ {t('split_50_50', '50 / 50 Split')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const tot = parseFloat(billData?.final_amount || 0);
                                    const cash = parseFloat(partialCashAmount || 0);
                                    const rem = Math.max(0, Math.round((tot - cash) * 100) / 100);
                                    setPartialOnlineAmount(String(rem));
                                  }}
                                  style={{
                                    flex: 1,
                                    padding: '6px 8px',
                                    borderRadius: '8px',
                                    backgroundColor: 'rgba(14,165,233,0.12)',
                                    color: '#0ea5e9',
                                    border: '1px solid rgba(14,165,233,0.3)',
                                    fontSize: '11px',
                                    fontWeight: 800,
                                    cursor: 'pointer'
                                  }}
                                >
                                  Fill Online Rem.
                                </button>
                              </div>

                              {/* Cash Amount Field */}
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                  <label style={{ fontSize: '11px', fontWeight: 800, color: '#10b981' }}>
                                    💵 {t('cash_amount', 'Cash Amount')} (₹)
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const tot = parseFloat(billData?.final_amount || 0);
                                      const online = parseFloat(partialOnlineAmount || 0);
                                      const rem = Math.max(0, Math.round((tot - online) * 100) / 100);
                                      setPartialCashAmount(String(rem));
                                    }}
                                    style={{ fontSize: '10px', background: 'none', border: 'none', color: '#10b981', fontWeight: 800, cursor: 'pointer', textDecoration: 'underline' }}
                                  >
                                    {t('fill_balance', 'Fill Balance')}
                                  </button>
                                </div>
                                <input
                                  type="number"
                                  min="0"
                                  max={billData?.final_amount || undefined}
                                  step="any"
                                  placeholder="0.00"
                                  value={partialCashAmount}
                                  onChange={(e) => setPartialCashAmount(e.target.value)}
                                  style={{
                                    padding: '10px 12px',
                                    borderRadius: '10px',
                                    border: '1px solid var(--border-color)',
                                    backgroundColor: 'var(--bg-base)',
                                    color: 'var(--text-primary)',
                                    fontWeight: 800,
                                    fontSize: '14px',
                                    outline: 'none',
                                    width: '100%',
                                    boxSizing: 'border-box'
                                  }}
                                />
                              </div>

                              {/* Online Amount Field */}
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                  <label style={{ fontSize: '11px', fontWeight: 800, color: '#0ea5e9' }}>
                                    💳 {t('online_amount', 'Online Amount')} (₹)
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const tot = parseFloat(billData?.final_amount || 0);
                                      const cash = parseFloat(partialCashAmount || 0);
                                      const rem = Math.max(0, Math.round((tot - cash) * 100) / 100);
                                      setPartialOnlineAmount(String(rem));
                                    }}
                                    style={{ fontSize: '10px', background: 'none', border: 'none', color: '#0ea5e9', fontWeight: 800, cursor: 'pointer', textDecoration: 'underline' }}
                                  >
                                    {t('fill_balance', 'Fill Balance')}
                                  </button>
                                </div>
                                <input
                                  type="number"
                                  min="0"
                                  max={billData?.final_amount || undefined}
                                  step="any"
                                  placeholder="0.00"
                                  value={partialOnlineAmount}
                                  onChange={(e) => setPartialOnlineAmount(e.target.value)}
                                  style={{
                                    padding: '10px 12px',
                                    borderRadius: '10px',
                                    border: '1px solid var(--border-color)',
                                    backgroundColor: 'var(--bg-base)',
                                    color: 'var(--text-primary)',
                                    fontWeight: 800,
                                    fontSize: '14px',
                                    outline: 'none',
                                    width: '100%',
                                    boxSizing: 'border-box'
                                  }}
                                />
                              </div>

                              {/* Summary & Difference Calculation Banner */}
                              {(() => {
                                const billTotal = parseFloat(billData?.final_amount || 0);
                                const cash = parseFloat(partialCashAmount || 0);
                                const online = parseFloat(partialOnlineAmount || 0);
                                const totalPaid = Math.round((cash + online) * 100) / 100;
                                const roundedTotal = Math.round(billTotal * 100) / 100;
                                const diff = Math.round((roundedTotal - totalPaid) * 100) / 100;
                                const isMatch = Math.abs(diff) < 0.01 && (cash > 0 || online > 0);
                                const isUnder = diff > 0.009;
                                const isOver = diff < -0.009;

                                return (
                                  <div style={{
                                    padding: '10px 12px',
                                    borderRadius: '10px',
                                    backgroundColor: isMatch ? 'rgba(16,185,129,0.1)' : isOver ? 'rgba(239,68,68,0.1)' : 'rgba(245,158,11,0.1)',
                                    border: `1px solid ${isMatch ? '#10b981' : isOver ? '#ef4444' : '#f59e0b'}`,
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '4px'
                                  }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', fontWeight: 800 }}>
                                      <span style={{ color: 'var(--text-secondary)' }}>{t('total_paid', 'Total Paid')}:</span>
                                      <span style={{ color: isMatch ? '#10b981' : isOver ? '#ef4444' : '#f59e0b', fontWeight: 900 }}>
                                        ₹{totalPaid.toFixed(2)} / ₹{roundedTotal.toFixed(2)}
                                      </span>
                                    </div>
                                    {isMatch ? (
                                      <div style={{ color: '#10b981', fontSize: '11px', fontWeight: 900, display: 'flex', alignItems: 'center', gap: '4px' }}>
                                        ✓ {t('amounts_match_ready', 'Amounts match! Ready to settle.')}
                                      </div>
                                    ) : isUnder ? (
                                      <div style={{ color: '#f59e0b', fontSize: '11px', fontWeight: 900 }}>
                                        ⚠️ ₹{diff.toFixed(2)} {t('remaining_to_allocate', 'remaining to allocate')}
                                      </div>
                                    ) : isOver ? (
                                      <div style={{ color: '#ef4444', fontSize: '11px', fontWeight: 900 }}>
                                        ❌ ₹{Math.abs(diff).toFixed(2)} {t('excess_amount', 'excess amount (exceeds bill)')}
                                      </div>
                                    ) : (
                                      <div style={{ color: '#f59e0b', fontSize: '11px', fontWeight: 800 }}>
                                        Enter cash and online payment amounts
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>
                          )}

                          {selectedPaymentMethod === 'credit' && (
                            <div style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '12px', textAlign: 'left' }}>
                              <div style={{ display: 'flex', gap: '8px' }}>
                                <button 
                                  type="button" 
                                  className="btn-no-override"
                                  onClick={() => setPartyType('customer')}
                                  style={{ 
                                    flex: 1, 
                                    padding: '12px', 
                                    borderRadius: '12px', 
                                    fontSize: '13px', 
                                    fontWeight: 900, 
                                    backgroundColor: partyType === 'customer' ? '#0ea5e9' : 'var(--bg-card)', 
                                    color: partyType === 'customer' ? '#ffffff' : 'var(--text-secondary)', 
                                    border: '1px solid ' + (partyType === 'customer' ? '#0ea5e9' : 'var(--border-color)'), 
                                    cursor: 'pointer'
                                  }}
                                >
                                  {t('customer', 'Customer')}
                                </button>
                                <button 
                                  type="button" 
                                  className="btn-no-override"
                                  onClick={() => setPartyType('vendor')}
                                  style={{ 
                                    flex: 1, 
                                    padding: '12px', 
                                    borderRadius: '12px', 
                                    fontSize: '13px', 
                                    fontWeight: 900, 
                                    backgroundColor: partyType === 'vendor' ? '#0ea5e9' : 'var(--bg-card)', 
                                    color: partyType === 'vendor' ? '#ffffff' : 'var(--text-secondary)', 
                                    border: '1px solid ' + (partyType === 'vendor' ? '#0ea5e9' : 'var(--border-color)'), 
                                    cursor: 'pointer'
                                  }}
                                >
                                  {t('vendor', 'Vendor')}
                                </button>
                              </div>
  
                              {partyType === 'customer' ? (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                  <div>
                                    <input 
                                      placeholder={t('customer_name', 'Customer Name')}
                                      value={customerName}
                                      onChange={e => {
                                        setCustomerName(e.target.value);
                                        if (e.target.value.trim()) setCustomerNameError('');
                                      }}
                                      style={{ 
                                        padding: '12px 14px', 
                                        borderRadius: '12px', 
                                        border: customerNameError ? '1.5px solid #ef4444' : '1px solid var(--border-color)', 
                                        backgroundColor: 'var(--bg-card)', 
                                        color: 'var(--text-primary)', 
                                        fontWeight: 800, 
                                        fontSize: '13px', 
                                        outline: 'none', 
                                        width: '100%', 
                                        boxSizing: 'border-box'
                                      }}
                                    />
                                    {customerNameError && (
                                      <span style={{ color: '#ef4444', fontSize: '11px', fontWeight: 800, marginTop: '4px', display: 'block', paddingLeft: '4px' }}>
                                        {customerNameError}
                                      </span>
                                    )}
                                  </div>
                                  <div>
                                    <input 
                                      placeholder={t('mobile_number', 'Mobile Number')}
                                      value={customerPhone}
                                      onChange={e => {
                                        setCustomerPhone(e.target.value);
                                        if (e.target.value.trim()) setCustomerPhoneError('');
                                      }}
                                      style={{ 
                                        padding: '12px 14px', 
                                        borderRadius: '12px', 
                                        border: customerPhoneError ? '1.5px solid #ef4444' : '1px solid var(--border-color)', 
                                        backgroundColor: 'var(--bg-card)', 
                                        color: 'var(--text-primary)', 
                                        fontWeight: 800, 
                                        fontSize: '13px', 
                                        outline: 'none', 
                                        width: '100%', 
                                        boxSizing: 'border-box'
                                      }}
                                    />
                                    {customerPhoneError && (
                                      <span style={{ color: '#ef4444', fontSize: '11px', fontWeight: 800, marginTop: '4px', display: 'block', paddingLeft: '4px' }}>
                                        {customerPhoneError}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              ) : (
                                 <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                   {vendors.length === 0 ? (
                                     <div style={{ color: 'var(--text-muted)', fontSize: '12px', textAlign: 'center', padding: '12px', backgroundColor: 'var(--bg-card)', borderRadius: '12px', border: '1px solid var(--border-color)' }}>{t('no_vendors_registered', 'No vendors registered.')}</div>
                                   ) : (
                                     <div>
                                       <select 
                                         value={selectedVendorId || ''} 
                                         onChange={(e) => {
                                           setSelectedVendorId(e.target.value);
                                           if (e.target.value) setVendorError('');
                                         }}
                                         style={{
                                           padding: '12px 14px', 
                                           borderRadius: '12px', 
                                           border: vendorError ? '1.5px solid #ef4444' : '1px solid var(--border-color)', 
                                           backgroundColor: 'var(--bg-card)', 
                                           color: 'var(--text-primary)', 
                                           fontWeight: 800, 
                                           fontSize: '13px', 
                                           outline: 'none', 
                                           width: '100%', 
                                           boxSizing: 'border-box'
                                         }}
                                       >
                                         <option value="" disabled>{t('select_vendor', 'Select Vendor')}</option>
                                         {vendors.map(v => (
                                           <option key={v.id} value={v.id}>{v.name} {v.phone ? `(${v.phone})` : ''}</option>
                                         ))}
                                       </select>
                                       {vendorError && (
                                         <span style={{ color: '#ef4444', fontSize: '11px', fontWeight: 800, marginTop: '4px', display: 'block', paddingLeft: '4px' }}>
                                           {vendorError}
                                         </span>
                                       )}
                                     </div>
                                   )}
                                 </div>
                              )}
  
                              <button 
                                type="button"
                                className="btn-no-override"
                                onClick={() => confirmPayment('credit')}
                                style={{ 
                                  width: '100%', 
                                  padding: '14px', 
                                  borderRadius: '14px', 
                                  backgroundColor: '#10b981', 
                                  color: '#ffffff', 
                                  border: 'none', 
                                  cursor: 'pointer', 
                                  fontWeight: '900', 
                                  fontSize: '14px', 
                                  textTransform: 'uppercase', 
                                  marginTop: '4px'
                                }}
                              >
                                {t('settle_without_print', 'Settle Without Print')}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                  </div>
  
                  {user?.whatsAppBillingEnabled && selectedPaymentMethod !== 'credit' && (
                     <div style={{ backgroundColor: 'var(--bg-card)', padding: '14px', borderRadius: '16px', display: 'flex', alignItems: 'center', gap: '10px', border: '1px solid var(--border-color)' }}>
                        <Phone size={16} color="var(--text-muted)" />
                        <input 
                           placeholder={t('enter_mobile_no', 'Enter Mobile No')} 
                           value={customerPhone} 
                           onChange={(e) => setCustomerPhone(e.target.value)}
                           style={{ border: 'none', width: '100%', outline: 'none', fontWeight: 800, fontSize: '13px', backgroundColor: 'transparent', color: 'var(--text-primary)', WebkitAppearance: 'none' }}
                        />
                     </div>
                   )}

                  {String(table.table_number || table.id || '').toLowerCase().includes('token') ? (
                     <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                       <button onClick={printToken} style={{ width: '100%', padding: '14px', borderRadius: '14px', backgroundColor: '#f59e0b', color: '#ffffff', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontWeight: '900', fontSize: '13px', boxShadow: '0 4px 12px rgba(245,158,11,0.25)' }}>
                          <Ticket size={16} /> {t('print_token', 'Print Token')}
                       </button>
                       <div style={{ display: 'flex', gap: '10px' }}>
                         <button onClick={printBill} style={{ flex: 1, padding: '14px', borderRadius: '14px', backgroundColor: '#3b82f6', color: '#ffffff', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontWeight: '900', fontSize: '12px', boxShadow: '0 4px 12px rgba(59,130,246,0.25)' }}>
                            <Printer size={16} /> {t('settle_and_print', 'Settle & Print')}
                         </button>
                         <button onClick={settleWithoutPrint} style={{ flex: 1, padding: '14px', borderRadius: '14px', backgroundColor: '#10b981', color: '#ffffff', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontWeight: '900', fontSize: '12px', boxShadow: '0 4px 12px rgba(16,185,129,0.25)' }}>
                            <CheckCircle size={16} /> {t('settle_without_print', 'Settle Without Print')}
                         </button>
                       </div>
                       {user?.whatsAppBillingEnabled && selectedPaymentMethod !== 'credit' && (
                         <button onClick={shareViaWhatsApp} style={{ width: '100%', padding: '14px', borderRadius: '14px', backgroundColor: '#059669', color: '#ffffff', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontWeight: '800', fontSize: '13px' }}>
                            <MessageCircle size={16} /> {t('whatsapp', 'WhatsApp')}
                         </button>
                       )}
                     </div>
                  ) : (
                     <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        {selectedPaymentMethod !== 'credit' && (
                          <div style={{ display: 'flex', gap: '10px' }}>
                             <button onClick={printBill} style={{ flex: 1, padding: '14px', borderRadius: '14px', backgroundColor: '#3b82f6', color: '#ffffff', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontWeight: '800', fontSize: '13px' }}>
                                <Printer size={16} /> {!billData.is_paid ? t('print', 'Print') : t('re_print', 'Re-Print')}
                             </button>
                             {!billData.is_paid && (
                               <button onClick={settleWithoutPrint} style={{ flex: 1, padding: '14px', borderRadius: '14px', backgroundColor: '#10b981', color: '#ffffff', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontWeight: '900', fontSize: '12px', boxShadow: '0 4px 12px rgba(16,185,129,0.25)' }}>
                                  <CheckCircle size={16} /> {t('settle_without_print', 'Settle Without Print')}
                               </button>
                             )}
                          </div>
                        )}
                        {user?.whatsAppBillingEnabled && selectedPaymentMethod !== 'credit' && (
                          <button onClick={shareViaWhatsApp} style={{ width: '100%', padding: '14px', borderRadius: '14px', backgroundColor: '#22c55e', color: '#ffffff', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontWeight: '800', fontSize: '13px' }}>
                             <MessageCircle size={16} /> {t('whatsapp', 'WhatsApp')}
                          </button>
                        )}
                     </div>
                  )}
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Cancel Order Confirmation Modal */}
      {showCancelConfirmModal && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.85)', zIndex: 4000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', backdropFilter: 'blur(8px)' }}>
          <div style={{ width: '100%', maxWidth: '440px', backgroundColor: 'var(--bg-card)', borderRadius: '24px', padding: '28px', border: '1px solid var(--bg-border)', display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <div style={{ width: '48px', height: '48px', borderRadius: '16px', backgroundColor: 'rgba(239, 68, 68, 0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#f43f5e', border: '1px solid rgba(239, 68, 68, 0.3)' }}>
                <Ban size={24} />
              </div>
              <div>
                <h3 style={{ fontSize: '18px', fontWeight: 900, color: 'var(--text-primary)', margin: 0 }}>{t('cancel_order_modal_title', 'Cancel Order & Clear Table')}</h3>
                <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '4px 0 0 0', fontWeight: 600 }}>{t('table', 'Table')}: {table.table_numberByFloor || table.table_number}</p>
              </div>
            </div>

            <p style={{ color: 'var(--text-primary)', fontSize: '13px', lineHeight: 1.5, margin: 0, fontWeight: 600 }}>
              {t('cancel_order_modal_desc', 'Are you sure you want to cancel this order and clear the table? A record will be logged in Cancel Orders audit history.')}
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase' }}>{t('cancellation_reason_label', 'CANCELLATION REASON (OPTIONAL)')}</label>
              <input 
                type="text" 
                placeholder={t('cancellation_reason_placeholder', 'e.g. Customer left / Wrong order')} 
                value={cancellationReason}
                onChange={e => setCancellationReason(e.target.value)}
                style={{ width: '100%', padding: '12px 14px', borderRadius: '12px', backgroundColor: 'var(--bg-base)', border: '1px solid var(--bg-border)', color: 'var(--text-primary)', fontWeight: 600, fontSize: '13px', outline: 'none' }}
              />
            </div>

            <div style={{ display: 'flex', gap: '12px' }}>
              <button 
                type="button" 
                onClick={() => setShowCancelConfirmModal(false)}
                style={{ flex: 1, padding: '12px', borderRadius: '12px', backgroundColor: 'var(--bg-base)', border: '1px solid var(--bg-border)', color: 'var(--text-primary)', fontWeight: 800, cursor: 'pointer', fontSize: '13px' }}
              >
                {t('keep_order', 'Keep Order')}
              </button>
              <button 
                type="button" 
                onClick={handleConfirmCancelOrder}
                style={{ flex: 1, padding: '12px', borderRadius: '12px', backgroundColor: '#f43f5e', border: 'none', color: '#ffffff', fontWeight: 900, cursor: 'pointer', fontSize: '13px', boxShadow: '0 4px 12px rgba(244, 63, 94, 0.3)' }}
              >
                {t('yes_cancel_order', 'Yes, Cancel Order')}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Custom Delete Partner Modal */}
      {partnerToDelete && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0, 0, 0, 0.8)', backdropFilter: 'blur(8px)', zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
          <div style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '24px', padding: '24px', maxWidth: '400px', width: '100%', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)', textAlign: 'center' }}>
            <div style={{ width: '48px', height: '48px', borderRadius: '50%', backgroundColor: 'rgba(239, 68, 68, 0.15)', color: '#ef4444', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
              <Trash2 size={24} />
            </div>
            <h3 style={{ fontSize: '18px', fontWeight: 800, color: 'var(--text-primary)', margin: '0 0 8px' }}>Remove Delivery Partner?</h3>
            <p style={{ fontSize: '14px', color: 'var(--text-secondary)', margin: '0 0 24px', lineHeight: 1.5 }}>
              Are you sure you want to remove <strong style={{ color: 'var(--text-primary)' }}>"{partnerToDelete}"</strong>? This service option will be removed from your counter options.
            </p>
            <div style={{ display: 'flex', gap: '12px' }}>
              <button
                type="button"
                onClick={() => setPartnerToDelete(null)}
                style={{ flex: 1, padding: '12px', borderRadius: '12px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-base)', color: 'var(--text-primary)', fontWeight: 700, fontSize: '14px', cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const updated = customDeliveryPartners.filter(p => p !== partnerToDelete);
                  setCustomDeliveryPartners(updated);
                  localStorage.setItem('cfg_custom_delivery_partners', JSON.stringify(updated));
                  if (selectedDeliveryPartner === partnerToDelete) setSelectedDeliveryPartner('');
                  toast.success(`Removed ${partnerToDelete}`);
                  setPartnerToDelete(null);
                }}
                style={{ flex: 1, padding: '12px', borderRadius: '12px', border: 'none', backgroundColor: '#ef4444', color: '#ffffff', fontWeight: 800, fontSize: '14px', cursor: 'pointer', boxShadow: '0 4px 12px rgba(239, 68, 68, 0.3)' }}
              >
                Yes, Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom Rename Partner Modal */}
      {partnerToRename && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0, 0, 0, 0.8)', backdropFilter: 'blur(8px)', zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
          <div style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '24px', padding: '24px', maxWidth: '400px', width: '100%', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)' }}>
            <div style={{ width: '48px', height: '48px', borderRadius: '50%', backgroundColor: 'rgba(168, 85, 247, 0.15)', color: '#a855f7', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
              <Edit2 size={24} />
            </div>
            <h3 style={{ fontSize: '18px', fontWeight: 800, color: 'var(--text-primary)', margin: '0 0 8px', textAlign: 'center' }}>Rename Delivery Service</h3>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '0 0 16px', textAlign: 'center' }}>
              Enter a new name for <strong style={{ color: 'var(--text-primary)' }}>"{partnerToRename}"</strong>
            </p>
            <input
              type="text"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (renameValue.trim() && renameValue.trim() !== partnerToRename) {
                    const updated = customDeliveryPartners.map(p => p === partnerToRename ? renameValue.trim() : p);
                    setCustomDeliveryPartners(updated);
                    localStorage.setItem('cfg_custom_delivery_partners', JSON.stringify(updated));
                    if (selectedDeliveryPartner === partnerToRename) setSelectedDeliveryPartner(renameValue.trim());
                    toast.success(`Renamed to ${renameValue.trim()}`);
                  }
                  setPartnerToRename(null);
                }
              }}
              placeholder="Delivery Service Name"
              style={{ width: '100%', padding: '12px 16px', borderRadius: '12px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-base)', color: 'var(--text-primary)', fontSize: '14px', outline: 'none', marginBottom: '20px', boxSizing: 'border-box' }}
              autoFocus
            />
            <div style={{ display: 'flex', gap: '12px' }}>
              <button
                type="button"
                onClick={() => setPartnerToRename(null)}
                style={{ flex: 1, padding: '12px', borderRadius: '12px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-base)', color: 'var(--text-primary)', fontWeight: 700, fontSize: '14px', cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (renameValue.trim() && renameValue.trim() !== partnerToRename) {
                    const updated = customDeliveryPartners.map(p => p === partnerToRename ? renameValue.trim() : p);
                    setCustomDeliveryPartners(updated);
                    localStorage.setItem('cfg_custom_delivery_partners', JSON.stringify(updated));
                    if (selectedDeliveryPartner === partnerToRename) setSelectedDeliveryPartner(renameValue.trim());
                    toast.success(`Renamed to ${renameValue.trim()}`);
                  }
                  setPartnerToRename(null);
                }}
                style={{ flex: 1, padding: '12px', borderRadius: '12px', border: 'none', backgroundColor: '#a855f7', color: '#ffffff', fontWeight: 800, fontSize: '14px', cursor: 'pointer', boxShadow: '0 4px 12px rgba(168, 85, 247, 0.3)' }}
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      <SwapModal isOpen={isSwapModalOpen} onClose={() => setSwapModalOpen(false)} tables={allTables} onSwap={handleSwapTable} currentTable={table} />
    </div>
  );
};

export default OrderModal;
