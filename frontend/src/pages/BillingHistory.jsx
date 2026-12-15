import { useState, useEffect, useMemo } from 'react';
import api from '../services/api';
import { toast } from 'react-hot-toast';
import { shareBillPDFViaWhatsApp } from '../utils/pdfBill';
import { exportAnalyticsPdf } from '../utils/pdfExporter';
import { Receipt, History, IndianRupee, Calendar, Search, Ban, CheckCircle, Phone, Printer, MessageCircle, BarChart2, Download, ArrowLeft, ArrowUp, ArrowDown, Edit2, Lock, KeyRound, Eye, EyeOff } from 'lucide-react';
import { QRCodeCanvas } from 'qrcode.react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import {
  getInternalPasswordStatus,
  verifyInternalPassword,
  resetBillingHistoryPassword
} from '../services/internalPasswordService';
import EditBillModal from '../components/EditBillModal';
import pdfMake from 'pdfmake/build/pdfmake';
import pdfFonts from 'pdfmake/build/vfs_fonts';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { enrichItemsWithMarathiNames } from '../db/localDb';

const getVfs = () => {
  if (pdfFonts && pdfFonts.pdfMake) return pdfFonts.pdfMake.vfs;
  if (pdfFonts && pdfFonts.default && pdfFonts.default.pdfMake) return pdfFonts.default.pdfMake.vfs;
  return pdfFonts;
};

// Utility to safely parse SQLite timestamps (YYYY-MM-DD HH:MM:SS) into cross-platform valid Dates
const safeDate = (dateString) => {
    if (!dateString) return new Date();
    if (dateString instanceof Date) return isNaN(dateString.getTime()) ? new Date() : dateString;
    try {
        const safeStr = typeof dateString === 'string' ? dateString.replace(' ', 'T') : String(dateString);
        const d = new Date(safeStr);
        if (!isNaN(d.getTime())) return d;
    } catch (e) {}
    return new Date();
};

const BillingHistory = () => {
    const { user } = useAuth();
    const { t, language, menuLanguage, getItemDisplayName } = useLanguage();
    const [authChecking, setAuthChecking] = useState(true);
    const [isLocked, setIsLocked] = useState(false);
    const [lockPassword, setLockPassword] = useState('');
    const [showLockPassword, setShowLockPassword] = useState(false);
    const [lockError, setLockError] = useState('');
    const [verifyingLock, setVerifyingLock] = useState(false);
    const [forgotMode, setForgotMode] = useState(false);
    const [resetInitialCode, setResetInitialCode] = useState('');
    const [resetNewPwd, setResetNewPwd] = useState('');
    const [resetConfirmPwd, setResetConfirmPwd] = useState('');
    const [resettingPwd, setResettingPwd] = useState(false);
    const [bills, setBills] = useState([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [paymentFilter, setPaymentFilter] = useState('ALL');
    const [dateFilter, setDateFilter] = useState('today'); // 'today', 'yesterday', 'specific', 'all'
    const [specificDate, setSpecificDate] = useState(() => {
        const d = new Date();
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    });
    const [selectedBill, setSelectedBill] = useState(null);
    const [editingBill, setEditingBill] = useState(null);
    const [customerPhone, setCustomerPhone] = useState('');
    const [currentPage, setCurrentPage] = useState(1);
    const itemsPerPage = 15;
    const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' && window.innerWidth <= 768);

    useEffect(() => {
        const handleResize = () => setIsMobile(window.innerWidth <= 768);
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    const [activeView, setActiveView] = useState('history'); // 'history' or 'analytics'
    const [analyticsFilter, setAnalyticsFilter] = useState('Today'); // 'Today', 'Month', 'Year', 'Custom'
    const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth().toString());
    const [selectedYear, setSelectedYear] = useState(new Date().getFullYear().toString());
    const [startDate, setStartDate] = useState(new Date().toISOString().split('T')[0]);
    const [endDate, setEndDate] = useState(new Date().toISOString().split('T')[0]);
    const [itemSortConfig, setItemSortConfig] = useState({ key: 'quantity', direction: 'desc' });
    const [itemSearchTerm, setItemSearchTerm] = useState('');

    const fetchHistory = async () => {
        try {
            const res = await api.get('/bills/history');
            const rawData = Array.isArray(res.data) ? res.data : (res.data?.bills || res.data?.data || []);
            const data = Array.isArray(rawData) ? rawData : [];
            // Parse items_json if it exists (from our backend modification)
            const parsedData = await Promise.all(data.map(async (b) => {
                let parsedItems = Array.isArray(b.items) && b.items.length > 0 ? b.items : [];
                if (b.items_json && parsedItems.length === 0) {
                    try {
                        parsedItems = JSON.parse(b.items_json);
                    } catch (e) {}
                }
                const enriched = parsedItems.length > 0 ? await enrichItemsWithMarathiNames(parsedItems) : parsedItems;
                return { ...b, parsedItems: enriched, items: enriched };
            }));
            setBills(parsedData);
        } catch (err) {
            console.error('[FETCH BILLS HISTORY ERR]', err);
            toast.error('Failed to load transaction history');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        let active = true;
        const initAccess = async () => {
            try {
                const status = await getInternalPasswordStatus();
                if (!active) return;
                if (status?.hasBillingHistoryPassword) {
                    setIsLocked(true);
                    setLoading(false);
                } else {
                    setIsLocked(false);
                    fetchHistory();
                }
            } catch (err) {
                if (!active) return;
                setIsLocked(false);
                fetchHistory();
            } finally {
                if (active) setAuthChecking(false);
            }
        };
        initAccess();
        return () => { active = false; };
    }, []);

    const [totalExpenses, setTotalExpenses] = useState(0);

    const fetchExpensesForAnalytics = async () => {
        try {
            let expFilter = analyticsFilter;
            let sDate = startDate;
            let eDate = endDate;
            if (analyticsFilter === 'Month') {
                const y = parseInt(selectedYear);
                const m = parseInt(selectedMonth);
                const firstDay = new Date(y, m, 1);
                const lastDay = new Date(y, m + 1, 0);
                sDate = firstDay.toISOString().split('T')[0];
                eDate = lastDay.toISOString().split('T')[0];
                expFilter = 'Custom';
            } else if (analyticsFilter === 'Year') {
                expFilter = 'Year';
            }

            const res = await api.get('/expenses/summary', {
                params: {
                    filter: expFilter,
                    startDate: sDate,
                    endDate: eDate
                }
            });
            setTotalExpenses(parseFloat(res.data.total_expenses || 0));
        } catch (err) {
            console.error('Failed to fetch expenses for analytics', err);
        }
    };

    useEffect(() => {
        if (!authChecking && !isLocked) {
            fetchExpensesForAnalytics();
        }
    }, [authChecking, isLocked, analyticsFilter, selectedMonth, selectedYear, startDate, endDate]);

    // --- Helper for detecting Parcel ---
    const isParcel = (tableNo) => {
        return tableNo && tableNo.toLowerCase().includes('parcel');
    };

    // Helper to extract cash & online amounts accurately for single & partial payment bills
    const getBillCashAndOnline = (b) => {
        const finalAmt = parseFloat(b.final_amount ?? b.total_amount ?? 0);
        const method = (b.payment_method || '').toLowerCase();
        if (method === 'partial') {
            const c = parseFloat(b.cash_amount != null ? b.cash_amount : 0);
            const o = parseFloat(b.online_amount != null ? b.online_amount : 0);
            return { cash: c, online: o };
        } else if (method === 'cash') {
            const c = b.cash_amount != null && parseFloat(b.cash_amount) > 0 ? parseFloat(b.cash_amount) : finalAmt;
            return { cash: c, online: 0 };
        } else if (method === 'credit') {
            return { cash: 0, online: 0 };
        } else {
            // upi / online / default
            const o = b.online_amount != null && parseFloat(b.online_amount) > 0 ? parseFloat(b.online_amount) : finalAmt;
            return { cash: 0, online: o };
        }
    };

    // Helper to extract local date string YYYY-MM-DD
    const getLocalDateString = (dateInput) => {
        if (!dateInput) return '';
        const d = safeDate(dateInput);
        if (isNaN(d.getTime())) return '';
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    };

    // --- History View Logic ---
    const filteredBills = useMemo(() => {
        const todayStr = getLocalDateString(new Date());
        const yDate = new Date();
        yDate.setDate(yDate.getDate() - 1);
        const yesterdayStr = getLocalDateString(yDate);
        const s = (searchTerm || '').trim().toLowerCase();

        return (bills || []).filter(b => {
            if (!b) return false;

            // Date filter
            const bDateStr = getLocalDateString(b.created_at);
            if (dateFilter === 'today' && bDateStr !== todayStr) return false;
            if (dateFilter === 'yesterday' && bDateStr !== yesterdayStr) return false;
            if (dateFilter === 'specific' && bDateStr !== specificDate) return false;
            // 'all' includes all dates

            // Payment filter
            if (paymentFilter !== 'ALL') {
                const method = (b.payment_method || 'cash').toLowerCase();
                if (paymentFilter === 'cash' && method !== 'cash') return false;
                if (paymentFilter === 'online' && method !== 'upi' && method !== 'online') return false;
                if (paymentFilter === 'partial' && method !== 'partial') return false;
                if (paymentFilter === 'credit' && method !== 'credit') return false;
            }

            // Search filter
            if (!s) return true;
            const bNum = String(b.bill_number != null ? b.bill_number : '');
            const idStr = String(b.id || '');
            const tableStr = String(b.table_number || '').toLowerCase();
            return bNum.includes(s) || idStr.includes(s) || tableStr.includes(s);
        });
    }, [bills, dateFilter, specificDate, searchTerm, paymentFilter]);

    useEffect(() => {
        setCurrentPage(1);
    }, [dateFilter, specificDate, paymentFilter, searchTerm]);

    const totalPages = Math.ceil(filteredBills.length / itemsPerPage);
    const currentBills = filteredBills.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

    const filteredRevenue = useMemo(() => {
        return filteredBills.reduce((acc, b) => acc + parseFloat(b.final_amount ?? b.total_amount ?? 0), 0);
    }, [filteredBills]);

    const todayBills = useMemo(() => {
        const todayStr = getLocalDateString(new Date());
        return (bills || []).filter(b => {
            if (!b) return false;
            return getLocalDateString(b.created_at) === todayStr;
        });
    }, [bills]);

    const todayRevenue = useMemo(() => {
        return todayBills.reduce((acc, b) => acc + parseFloat(b.final_amount ?? b.total_amount ?? 0), 0);
    }, [todayBills]);

    // --- Analytics View Logic ---
    const getFilteredAnalyticsBills = () => {
        return bills.filter(b => {
            const billDate = safeDate(b.created_at);
            if (analyticsFilter === 'Today') {
                return billDate.toDateString() === new Date().toDateString();
            } else if (analyticsFilter === 'Month') {
                return billDate.getMonth().toString() === selectedMonth && billDate.getFullYear().toString() === selectedYear;
            } else if (analyticsFilter === 'Year') {
                return billDate.getFullYear().toString() === selectedYear;
            } else if (analyticsFilter === 'Custom') {
                const year = billDate.getFullYear();
                const month = String(billDate.getMonth() + 1).padStart(2, '0');
                const day = String(billDate.getDate()).padStart(2, '0');
                const billLocalDateStr = `${year}-${month}-${day}`;
                return billLocalDateStr >= startDate && billLocalDateStr <= endDate;
            }
            return false;
        });
    };

    const analyticsBills = getFilteredAnalyticsBills();

    const parcelBills = analyticsBills.filter(b => isParcel(b.table_number));
    const dineInBills = analyticsBills.filter(b => !isParcel(b.table_number));

    const totalParcelRevenue = parcelBills.reduce((acc, b) => acc + parseFloat(b.final_amount || 0), 0);
    const totalDineInRevenue = dineInBills.reduce((acc, b) => acc + parseFloat(b.final_amount || 0), 0);
    const grandTotalRevenue = totalParcelRevenue + totalDineInRevenue;

    const totalCashRevenue = analyticsBills
        .reduce((acc, b) => acc + getBillCashAndOnline(b).cash, 0);

    const totalOnlineRevenue = analyticsBills
        .reduce((acc, b) => acc + getBillCashAndOnline(b).online, 0);

    const itemSales = useMemo(() => {
        const itemMap = {};
        analyticsBills.forEach(b => {
            if (b.parsedItems) {
                b.parsedItems.forEach(item => {
                    if (!itemMap[item.name]) {
                        itemMap[item.name] = { name: item.name, marathi_name: item.marathi_name, quantity: 0, revenue: 0 };
                    }
                    itemMap[item.name].quantity += item.quantity;
                    itemMap[item.name].revenue += (item.price * item.quantity);
                });
            }
        });
        
        let arr = Object.values(itemMap);
        if (itemSearchTerm) {
            const q = itemSearchTerm.toLowerCase();
            arr = arr.filter(i =>
                String(i.name || '').toLowerCase().includes(q) ||
                String(i.marathi_name || '').toLowerCase().includes(q)
            );
        }
        
        arr.sort((a, b) => {
            if (a[itemSortConfig.key] < b[itemSortConfig.key]) {
                return itemSortConfig.direction === 'asc' ? -1 : 1;
            }
            if (a[itemSortConfig.key] > b[itemSortConfig.key]) {
                return itemSortConfig.direction === 'asc' ? 1 : -1;
            }
            return 0;
        });
        
        return arr;
    }, [analyticsBills, itemSortConfig, itemSearchTerm]);

    // --- Yearly Analytics (12 Months) ---
    const yearlyData = useMemo(() => {
        if (analyticsFilter !== 'Year') return [];
        const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
        const data = months.map(m => ({ month: m, parcelRev: 0, dineInRev: 0, totalRev: 0, cashRev: 0, onlineRev: 0 }));
        
        bills.forEach(b => {
            const d = new Date(b.created_at);
            if (d.getFullYear().toString() === selectedYear) {
                const isP = isParcel(b.table_number);
                const amt = parseFloat(b.final_amount || 0);
                const { cash: billCash, online: billOnline } = getBillCashAndOnline(b);
                const mIdx = d.getMonth();
                if (isP) data[mIdx].parcelRev += amt;
                else data[mIdx].dineInRev += amt;
                data[mIdx].cashRev += billCash;
                data[mIdx].onlineRev += billOnline;
                data[mIdx].totalRev += amt;
            }
        });
        return data;
    }, [bills, analyticsFilter, selectedYear]);

    const uniqueYears = useMemo(() => {
        const earliest = bills.length > 0 ? Math.min(...bills.map(b => new Date(b.created_at).getFullYear())) : new Date().getFullYear();
        const years = [];
        for (let i = new Date().getFullYear(); i >= earliest; i--) years.push(i.toString());
        return years;
    }, [bills]);

    const monthsList = useMemo(() => [
        { value: '0', label: t('january', 'January') }, { value: '1', label: t('february', 'February') }, { value: '2', label: t('march', 'March') }, { value: '3', label: t('april', 'April') },
        { value: '4', label: t('may', 'May') }, { value: '5', label: t('june', 'June') }, { value: '6', label: t('july', 'July') }, { value: '7', label: t('august', 'August') },
        { value: '8', label: t('september', 'September') }, { value: '9', label: t('october', 'October') }, { value: '10', label: t('november', 'November') }, { value: '11', label: t('december', 'December') }
    ], [t]);

    const handleBillClick = async (billOrId) => {
        const targetId = typeof billOrId === 'object' ? billOrId.id : billOrId;
        const existingBill = typeof billOrId === 'object' 
            ? billOrId 
            : bills.find(b => Number(b.id) === Number(targetId));

        try {
             const res = await api.get(`/bills/${targetId}`);
             const mergedItems = (res.data?.items && res.data.items.length > 0) 
                 ? res.data.items 
                 : (existingBill?.items || existingBill?.parsedItems || []);

             setSelectedBill({
                 ...existingBill,
                 ...res.data,
                 items: mergedItems,
                 parsedItems: mergedItems
             });
        } catch (err) {
             if (existingBill) {
                 const fallbackItems = existingBill.items || existingBill.parsedItems || [];
                 setSelectedBill({
                     ...existingBill,
                     items: fallbackItems,
                     parsedItems: fallbackItems
                 });
             } else {
                 toast.error('Failed to load bill details');
             }
        }
    };

    const handleEditBillClick = async (billOrId) => {
        const targetId = typeof billOrId === 'object' ? billOrId.id : billOrId;
        const existingBill = typeof billOrId === 'object'
            ? billOrId
            : bills.find(b => Number(b.id) === Number(targetId));

        try {
            const res = await api.get(`/bills/${targetId}`);
            const mergedItems = (res.data?.items && res.data.items.length > 0)
                ? res.data.items
                : (existingBill?.items || existingBill?.parsedItems || []);

            setEditingBill({
                ...existingBill,
                ...res.data,
                items: mergedItems,
                parsedItems: mergedItems
            });
        } catch (err) {
            if (existingBill) {
                const fallbackItems = existingBill.items || existingBill.parsedItems || [];
                setEditingBill({
                    ...existingBill,
                    items: fallbackItems,
                    parsedItems: fallbackItems
                });
            } else {
                toast.error('Failed to load bill for editing');
            }
        }
    };

    const handleBillUpdated = async (updatedBill) => {
        await fetchHistory();
        if (updatedBill && selectedBill && Number(selectedBill.id) === Number(updatedBill.id)) {
            setSelectedBill(prev => ({
                ...prev,
                ...updatedBill,
                items: updatedBill.items || prev?.items || [],
                parsedItems: updatedBill.items || prev?.parsedItems || []
            }));
        }
    };

    const printBill = async () => {
        if (!selectedBill) return;
        try {
            await api.post(`/bills/${selectedBill.id}/print`);
            toast.success('Print job spooled successfully');
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to trigger offline printing');
        }
    };

    const shareViaWhatsApp = async () => {
        if (!selectedBill) return;
        if (!customerPhone) {
            toast.error('Please enter a phone number first');
            return;
        }
        const toastId = toast.loading('Generating WhatsApp PDF bill...');
        try {
            await shareBillPDFViaWhatsApp(selectedBill, user, customerPhone);
            toast.success('WhatsApp PDF bill generated!', { id: toastId });
        } catch (e) {
            toast.error('Failed to share PDF bill: ' + e.message, { id: toastId });
        }
    };

    const exportPDF = async () => {
        const toastId = toast.loading('Exporting PDF report...');
        try {
            let dateRangeText = '';
            if (analyticsFilter === 'Today') {
                dateRangeText = new Date().toLocaleDateString();
            } else if (analyticsFilter === 'Custom') {
                dateRangeText = `${new Date(startDate).toLocaleDateString()} to ${new Date(endDate).toLocaleDateString()}`;
            } else if (analyticsFilter === 'Month') {
                dateRangeText = `${monthsList.find(m => m.value === selectedMonth)?.label} ${selectedYear}`;
            } else if (analyticsFilter === 'Year') {
                dateRangeText = `Year ${selectedYear}`;
            }

            const res = await exportAnalyticsPdf({
                hotelName: user?.hotel_name || user?.name || 'BESTBILL',
                dateRangeText,
                summary: {
                    total_revenue: grandTotalRevenue,
                    total_orders: analyticsBills.length,
                    cash_collection: totalCashRevenue,
                    online_collection: totalOnlineRevenue,
                    dine_in_sales: totalDineInRevenue,
                    parcel_sales: totalParcelRevenue
                },
                topItems: (itemSales || []).map(i => ({
                    item_name: getItemDisplayName(i),
                    qty: i.quantity,
                    revenue: i.revenue
                }))
            });

            if (res && res.success !== false) {
                toast.success('PDF report downloaded! Tap notification to open.', { id: toastId, duration: 4000 });
            } else {
                toast.error('Failed to export PDF report', { id: toastId });
            }
        } catch (err) {
            console.error('Export PDF error:', err);
            toast.error('Failed to export PDF: ' + (err.message || 'Error'), { id: toastId });
        }
    };

    const handleSort = (key) => {
        let direction = 'desc';
        if (itemSortConfig.key === key && itemSortConfig.direction === 'desc') {
            direction = 'asc';
        }
        setItemSortConfig({ key, direction });
    };

    const handleUnlockBilling = async (e) => {
        e.preventDefault();
        if (!lockPassword.trim()) {
            setLockError(t('enter_billing_password', 'Please enter Billing History password'));
            return;
        }
        setVerifyingLock(true);
        setLockError('');
        try {
            const res = await verifyInternalPassword({
                type: 'billing_history',
                password: lockPassword
            });
            if (!res?.valid) {
                setLockError(res?.message || 'Incorrect Billing History password');
                return;
            }
            setIsLocked(false);
            setLockPassword('');
            setLoading(true);
            fetchHistory();
        } catch (err) {
            setLockError(err?.message || 'Verification failed');
        } finally {
            setVerifyingLock(false);
        }
    };

    const handleForgotPasswordReset = async (e) => {
        e.preventDefault();
        if (!resetInitialCode.trim()) {
            setLockError('Please enter initial access password');
            return;
        }
        if (resetNewPwd.trim() && resetNewPwd.trim() !== resetConfirmPwd.trim()) {
            setLockError('New passwords do not match');
            return;
        }
        setResettingPwd(true);
        setLockError('');
        try {
            await resetBillingHistoryPassword({
                initialPassword: resetInitialCode.trim(),
                newPassword: resetNewPwd.trim()
            });
            toast.success(
                resetNewPwd.trim()
                    ? 'Billing History password updated!'
                    : 'Billing History password removed!'
            );
            setForgotMode(false);
            setResetInitialCode('');
            setResetNewPwd('');
            setResetConfirmPwd('');
            setIsLocked(false);
            setLoading(true);
            fetchHistory();
        } catch (err) {
            setLockError(err?.message || 'Invalid initial access password');
        } finally {
            setResettingPwd(false);
        }
    };

    if (authChecking) return null;

    if (isLocked) {
        return (
            <div style={{ width: '100%', minHeight: '65vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', boxSizing: 'border-box' }}>
                <div style={{ width: '100%', maxWidth: '420px', backgroundColor: 'var(--bg-card)', border: '1px solid var(--bg-border)', borderRadius: '24px', padding: isMobile ? '22px' : '32px', boxShadow: '0 20px 50px rgba(0, 0, 0, 0.25)', boxSizing: 'border-box' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: '10px', marginBottom: '22px' }}>
                        <div style={{ width: '56px', height: '56px', borderRadius: '18px', backgroundColor: 'rgba(14, 165, 233, 0.12)', border: '1px solid rgba(14, 165, 233, 0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0ea5e9' }}>
                            {forgotMode ? <KeyRound size={26} /> : <Lock size={26} />}
                        </div>
                        <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 900, color: 'var(--text-primary)' }}>
                            {forgotMode ? t('reset_billing_password', 'Reset Billing History Password') : t('billing_history_locked', 'Billing History Protected')}
                        </h2>
                        <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted)', fontWeight: 600 }}>
                            {forgotMode
                                ? 'Enter the initial access password (recovery key) and set a new password.'
                                : 'Enter your configured Billing History password to view invoices and analytics.'}
                        </p>
                    </div>

                    {!forgotMode ? (
                        <form onSubmit={handleUnlockBilling} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                            <div style={{ position: 'relative' }}>
                                <Lock size={16} style={{ position: 'absolute', left: '14px', top: '14px', color: 'var(--text-muted)' }} />
                                <input
                                    autoFocus
                                    type={showLockPassword ? 'text' : 'password'}
                                    value={lockPassword}
                                    onChange={(e) => {
                                        setLockPassword(e.target.value);
                                        if (lockError) setLockError('');
                                    }}
                                    placeholder={t('enter_billing_password', 'Enter Billing History Password')}
                                    style={{ width: '100%', boxSizing: 'border-box', backgroundColor: 'var(--bg-base)', border: `2px solid ${lockError ? '#f43f5e' : 'var(--bg-border)'}`, color: 'var(--text-primary)', borderRadius: '14px', padding: '12px 42px 12px 40px', fontSize: '14px', fontWeight: 700, outline: 'none' }}
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowLockPassword(prev => !prev)}
                                    style={{ position: 'absolute', right: '12px', top: '12px', border: 'none', background: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '2px' }}
                                >
                                    {showLockPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                                </button>
                            </div>

                            {lockError && (
                                <div style={{ fontSize: '12px', fontWeight: 800, color: '#f43f5e', backgroundColor: 'rgba(244, 63, 94, 0.1)', border: '1px solid rgba(244, 63, 94, 0.25)', borderRadius: '10px', padding: '8px 12px' }}>
                                    {lockError}
                                </div>
                            )}

                            <button
                                type="submit"
                                disabled={verifyingLock}
                                style={{ width: '100%', padding: '13px', borderRadius: '14px', border: 'none', backgroundColor: '#0ea5e9', color: '#ffffff', fontWeight: 900, fontSize: '14px', cursor: verifyingLock ? 'wait' : 'pointer' }}
                            >
                                {verifyingLock ? 'Verifying...' : 'Unlock Billing History'}
                            </button>

                            <button
                                type="button"
                                onClick={() => {
                                    setForgotMode(true);
                                    setLockError('');
                                    setResetInitialCode('');
                                    setResetNewPwd('');
                                    setResetConfirmPwd('');
                                }}
                                style={{ border: 'none', background: 'none', color: '#38bdf8', fontSize: '13px', fontWeight: 800, cursor: 'pointer', padding: '4px', alignSelf: 'center' }}
                            >
                                Forgot Password?
                            </button>
                        </form>
                    ) : (
                        <form onSubmit={handleForgotPasswordReset} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            <input
                                autoFocus
                                type="password"
                                value={resetInitialCode}
                                onChange={(e) => {
                                    setResetInitialCode(e.target.value);
                                    if (lockError) setLockError('');
                                }}
                                placeholder="Initial Access Password"
                                style={{ width: '100%', boxSizing: 'border-box', backgroundColor: 'var(--bg-base)', border: '2px solid var(--bg-border)', color: 'var(--text-primary)', borderRadius: '12px', padding: '12px 14px', fontSize: '14px', fontWeight: 700, outline: 'none' }}
                            />
                            <input
                                type="password"
                                value={resetNewPwd}
                                onChange={(e) => {
                                    setResetNewPwd(e.target.value);
                                    if (lockError) setLockError('');
                                }}
                                placeholder="New Password (blank to remove)"
                                style={{ width: '100%', boxSizing: 'border-box', backgroundColor: 'var(--bg-base)', border: '2px solid var(--bg-border)', color: 'var(--text-primary)', borderRadius: '12px', padding: '12px 14px', fontSize: '14px', fontWeight: 700, outline: 'none' }}
                            />
                            <input
                                type="password"
                                value={resetConfirmPwd}
                                onChange={(e) => {
                                    setResetConfirmPwd(e.target.value);
                                    if (lockError) setLockError('');
                                }}
                                placeholder="Confirm New Password"
                                style={{ width: '100%', boxSizing: 'border-box', backgroundColor: 'var(--bg-base)', border: '2px solid var(--bg-border)', color: 'var(--text-primary)', borderRadius: '12px', padding: '12px 14px', fontSize: '14px', fontWeight: 700, outline: 'none' }}
                            />

                            {lockError && (
                                <div style={{ fontSize: '12px', fontWeight: 800, color: '#f43f5e', backgroundColor: 'rgba(244, 63, 94, 0.1)', border: '1px solid rgba(244, 63, 94, 0.25)', borderRadius: '10px', padding: '8px 12px' }}>
                                    {lockError}
                                </div>
                            )}

                            <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setForgotMode(false);
                                        setLockError('');
                                    }}
                                    style={{ flex: 1, padding: '12px', borderRadius: '12px', border: '1px solid var(--bg-border)', backgroundColor: 'var(--bg-base)', color: 'var(--text-secondary)', fontWeight: 800, fontSize: '13px', cursor: 'pointer' }}
                                >
                                    Back
                                </button>
                                <button
                                    type="submit"
                                    disabled={resettingPwd}
                                    style={{ flex: 1, padding: '12px', borderRadius: '12px', border: 'none', backgroundColor: '#10b981', color: '#ffffff', fontWeight: 900, fontSize: '13px', cursor: resettingPwd ? 'wait' : 'pointer' }}
                                >
                                    {resettingPwd ? 'Resetting...' : 'Reset & Unlock'}
                                </button>
                            </div>
                        </form>
                    )}
                </div>
            </div>
        );
    }

    if (loading) return null;

    // --- Base Styles ---
    const tableStyle = { width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '14px', backgroundColor: 'var(--bg-card)', borderRadius: '12px', overflow: 'hidden' };
    const thStyle = { padding: '16px', borderBottom: '2px solid var(--bg-border)', color: 'var(--text-muted)', fontWeight: '800', textTransform: 'uppercase', fontSize: '12px', letterSpacing: '0.05em' };
    const tdStyle = { padding: '16px', borderBottom: '1px solid var(--border-rgba-05)', color: 'var(--text-primary)', fontWeight: '600' };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '32px', width: '100%', maxWidth: '1400px' }}>
            
            {/* Header & Dashboard Summary */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                   <h2 style={{fontSize: '28px', fontWeight: 900, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '12px', margin: 0 }}>
                      <History style={{ color: '#0ea5e9' }} size={32} />
                      {t('billing_history_title', 'Billing History')}
                   </h2>
                   <p style={{ color: 'var(--text-muted)', fontWeight: 600, fontSize: '15px', marginTop: '8px' }}>{t('billing_history_sub', 'Manage past transactions and analyze sales.')}</p>
                </div>
            </div>

            {/* Summary Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '24px' }}>
                <div style={{ backgroundColor: 'var(--bg-card)', borderRadius: '16px', padding: '24px', border: '1px solid var(--bg-border)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                        {dateFilter === 'today' ? t('todays_revenue', "Today's Revenue") : (dateFilter === 'yesterday' ? "Yesterday's Revenue" : (dateFilter === 'specific' ? `Revenue (${specificDate})` : "Total Revenue (All)"))}
                    </span>
                    <h3 style={{ fontSize: '32px', fontWeight: 900, color: '#10b981', margin: 0 }}>₹{filteredRevenue.toFixed(2)}</h3>
                </div>
                <div style={{ backgroundColor: 'var(--bg-card)', borderRadius: '16px', padding: '24px', border: '1px solid var(--bg-border)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                        {dateFilter === 'today' ? t('total_invoices_today', 'Total Invoices Today') : (dateFilter === 'yesterday' ? "Total Invoices Yesterday" : (dateFilter === 'specific' ? `Total Invoices (${specificDate})` : "Total Invoices (All)"))}
                    </span>
                    <h3 style={{ fontSize: '32px', fontWeight: 900, color: 'var(--text-primary)', margin: 0 }}>{filteredBills.length}</h3>
                </div>
                <div 
                    onClick={() => setActiveView(activeView === 'history' ? 'analytics' : 'history')}
                    style={{ backgroundColor: '#0ea5e9', borderRadius: '16px', padding: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px', cursor: 'pointer', transition: 'all 0.2s', boxShadow: '0 8px 16px rgba(14, 165, 233, 0.2)' }}
                    onMouseOver={(e) => e.currentTarget.style.transform = 'translateY(-2px)'}
                    onMouseOut={(e) => e.currentTarget.style.transform = 'translateY(0)'}
                >
                    {activeView === 'history' ? (
                        <>
                            <BarChart2 size={28} color="white" />
                            <span style={{ fontSize: '20px', fontWeight: 900, color: 'white' }}>{t('sales_analytics', 'Sales Analytics')}</span>
                        </>
                    ) : (
                        <>
                            <ArrowLeft size={28} color="white" />
                            <span style={{ fontSize: '20px', fontWeight: 900, color: 'white' }}>{t('back_to_history', 'Back to History')}</span>
                        </>
                    )}
                </div>
            </div>

            {/* Main Content Area */}
            {activeView === 'history' ? (
                // HISTORY VIEW (Table)
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                            <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: 'var(--text-primary)' }}>{t('transaction_history', 'Transaction History')}</h3>
                            <span style={{ backgroundColor: 'rgba(14, 165, 233, 0.12)', color: '#0ea5e9', border: '1px solid rgba(14, 165, 233, 0.3)', padding: '5px 14px', borderRadius: '20px', fontSize: '13px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                Total Bills: <strong style={{ color: '#0284c7', fontSize: '15px' }}>{filteredBills.length}</strong>
                            </span>
                        </div>
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                            {/* Date Filter Tabs */}
                            <div style={{ display: 'flex', backgroundColor: 'var(--bg-card)', border: '1px solid var(--bg-border)', borderRadius: '8px', padding: '3px', gap: '3px', alignItems: 'center' }}>
                                <button
                                    type="button"
                                    onClick={() => setDateFilter('today')}
                                    style={{
                                        padding: '7px 12px',
                                        borderRadius: '6px',
                                        border: 'none',
                                        cursor: 'pointer',
                                        fontSize: '12px',
                                        fontWeight: 800,
                                        backgroundColor: dateFilter === 'today' ? '#0ea5e9' : 'transparent',
                                        color: dateFilter === 'today' ? '#ffffff' : 'var(--text-muted)',
                                        transition: 'all 0.15s'
                                    }}
                                >
                                    Today's Bills
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setDateFilter('yesterday')}
                                    style={{
                                        padding: '7px 12px',
                                        borderRadius: '6px',
                                        border: 'none',
                                        cursor: 'pointer',
                                        fontSize: '12px',
                                        fontWeight: 800,
                                        backgroundColor: dateFilter === 'yesterday' ? '#0ea5e9' : 'transparent',
                                        color: dateFilter === 'yesterday' ? '#ffffff' : 'var(--text-muted)',
                                        transition: 'all 0.15s'
                                    }}
                                >
                                    Yesterday
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setDateFilter('specific')}
                                    style={{
                                        padding: '7px 12px',
                                        borderRadius: '6px',
                                        border: 'none',
                                        cursor: 'pointer',
                                        fontSize: '12px',
                                        fontWeight: 800,
                                        backgroundColor: dateFilter === 'specific' ? '#0ea5e9' : 'transparent',
                                        color: dateFilter === 'specific' ? '#ffffff' : 'var(--text-muted)',
                                        transition: 'all 0.15s'
                                    }}
                                >
                                    Specific Date
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setDateFilter('all')}
                                    style={{
                                        padding: '7px 12px',
                                        borderRadius: '6px',
                                        border: 'none',
                                        cursor: 'pointer',
                                        fontSize: '12px',
                                        fontWeight: 800,
                                        backgroundColor: dateFilter === 'all' ? '#0ea5e9' : 'transparent',
                                        color: dateFilter === 'all' ? '#ffffff' : 'var(--text-muted)',
                                        transition: 'all 0.15s'
                                    }}
                                >
                                    All Bills
                                </button>
                            </div>

                            {dateFilter === 'specific' && (
                                <input
                                    type="date"
                                    value={specificDate}
                                    onChange={(e) => setSpecificDate(e.target.value)}
                                    style={{
                                        backgroundColor: 'var(--bg-card)',
                                        border: '1px solid #0ea5e9',
                                        color: 'var(--text-primary)',
                                        padding: '8px 12px',
                                        borderRadius: '8px',
                                        fontWeight: 700,
                                        fontSize: '13px',
                                        outline: 'none',
                                        cursor: 'pointer'
                                    }}
                                />
                            )}

                            <select
                                value={paymentFilter}
                                onChange={(e) => {
                                    setPaymentFilter(e.target.value);
                                    setCurrentPage(1);
                                }}
                                style={{
                                    backgroundColor: 'var(--bg-card)',
                                    border: '1px solid var(--bg-border)',
                                    color: 'var(--text-primary)',
                                    padding: '10px 14px',
                                    borderRadius: '8px',
                                    outline: 'none',
                                    fontWeight: 800,
                                    fontSize: '13px',
                                    cursor: 'pointer'
                                }}
                            >
                                <option value="ALL">{t('all_payments', 'All Payment Methods')}</option>
                                <option value="cash">{t('cash', 'Cash')}</option>
                                <option value="online">{t('online', 'Online / UPI')}</option>
                                <option value="partial">{t('partial_payment', 'Partial Payment')}</option>
                                <option value="credit">{t('credit', 'Credit')}</option>
                            </select>
                            <div style={{ position: 'relative', width: isMobile ? '100%' : '260px' }}>
                                <Search style={{ position: 'absolute', top: '12px', left: '14px', color: 'var(--text-muted)' }} size={16} />
                                <input 
                                    placeholder={t('search_invoice_or_table', 'Search Invoice or Table...')}
                                    value={searchTerm}
                                    onChange={(e) => {
                                        setSearchTerm(e.target.value);
                                        setCurrentPage(1);
                                    }}
                                    style={{ width: '100%', backgroundColor: 'var(--bg-card)', border: '1px solid var(--bg-border)', color: 'var(--text-primary)', padding: '10px 14px 10px 40px', borderRadius: '8px', outline: 'none', fontWeight: 600, fontSize: '13px' }}
                                />
                            </div>
                        </div>
                    </div>

                    <div style={{ overflowX: 'auto', borderRadius: '12px', border: '1px solid var(--bg-border)' }}>
                        <table style={tableStyle}>
                            <thead>
                                <tr>
                                    <th style={thStyle}>{t('invoice_no', 'Invoice No')}</th>
                                    <th style={thStyle}>{t('date_time', 'Date & Time')}</th>
                                    <th style={thStyle}>{t('customer_type', 'Customer Type')}</th>
                                    <th style={thStyle}>{t('table_info', 'Table / Info')}</th>
                                    <th style={thStyle}>{t('total_amount', 'Total Amount')}</th>
                                    <th style={thStyle}>{t('status', 'Status')}</th>
                                    <th style={thStyle}>{t('actions', 'Actions')}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {currentBills.length === 0 ? (
                                    <tr>
                                        <td colSpan="7" style={{ textAlign: 'center', padding: '48px', color: 'var(--text-muted)' }}>
                                            <Ban size={32} style={{ margin: '0 auto 12px', opacity: 0.5 }} />
                                            <p style={{ margin: 0, fontWeight: 600 }}>{t('no_transactions_found', 'No transactions found.')}</p>
                                        </td>
                                    </tr>
                                ) : (
                                    currentBills.map(bill => (
                                        <tr key={bill.id} style={{ transition: 'background-color 0.2s' }} onMouseOver={e => e.currentTarget.style.backgroundColor = 'var(--bg-base)'} onMouseOut={e => e.currentTarget.style.backgroundColor = 'transparent'}>
                                            <td style={tdStyle}>#{bill.bill_number || bill.id}</td>
                                            <td style={tdStyle}>{safeDate(bill.created_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</td>
                                            <td style={tdStyle}>
                                                <span style={{ padding: '4px 8px', borderRadius: '4px', fontSize: '12px', fontWeight: 800, backgroundColor: isParcel(bill.table_number) ? 'rgba(245, 158, 11, 0.1)' : 'rgba(14, 165, 233, 0.1)', color: isParcel(bill.table_number) ? '#f59e0b' : '#0ea5e9' }}>
                                                    {isParcel(bill.table_number) ? t('parcel', 'PARCEL') : t('dine_in', 'DINE-IN')}
                                                </span>
                                            </td>
                                            <td style={tdStyle}>{bill.table_number}</td>
                                            <td style={{...tdStyle, color: '#10b981', fontWeight: 900}}>₹{parseFloat(bill.final_amount ?? bill.total_amount ?? 0).toFixed(2)}</td>
                                            <td style={tdStyle}>
                                                {bill.is_paid ? (
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                                                        <span style={{ fontSize: '11px', color: '#10b981', backgroundColor: 'rgba(16, 185, 129, 0.1)', padding: '2px 6px', borderRadius: '4px', fontWeight: 800, width: 'fit-content' }}>
                                                            {t('paid', 'PAID')}
                                                        </span>
                                                        {bill.payment_method?.toLowerCase() === 'partial' ? (
                                                            <span style={{ fontSize: '10px', color: '#8b5cf6', fontWeight: 800, backgroundColor: 'rgba(139,92,246,0.1)', padding: '2px 4px', borderRadius: '4px', width: 'fit-content' }}>
                                                                {t('partial', 'PARTIAL')} (💵₹{parseFloat(bill.cash_amount || 0).toFixed(0)} | 💳₹{parseFloat(bill.online_amount || 0).toFixed(0)})
                                                            </span>
                                                        ) : (
                                                            <span style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
                                                                {bill.payment_method || 'CASH'}
                                                            </span>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <span style={{ fontSize: '11px', color: '#f43f5e', backgroundColor: 'rgba(244, 63, 94, 0.1)', padding: '4px 8px', borderRadius: '4px', fontWeight: 800 }}>
                                                        {t('pending', 'UNPAID')}
                                                    </span>
                                                )}
                                            </td>
                                            <td style={tdStyle}>
                                                <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'nowrap' }}>
                                                    <button onClick={() => handleBillClick(bill)} style={{ padding: '6px 12px', backgroundColor: 'var(--bg-border)', border: 'none', borderRadius: '6px', color: 'var(--text-primary)', cursor: 'pointer', fontWeight: 700, fontSize: '12px', whiteSpace: 'nowrap' }}>
                                                        {t('view_details', 'View Details')}
                                                    </button>
                                                    <button onClick={() => handleEditBillClick(bill)} style={{ padding: '6px 12px', backgroundColor: 'rgba(245, 158, 11, 0.14)', border: '1px solid rgba(245, 158, 11, 0.45)', borderRadius: '6px', color: '#d97706', cursor: 'pointer', fontWeight: 700, fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '4px', whiteSpace: 'nowrap' }}>
                                                        <Edit2 size={12} /> {t('edit_bill', 'Edit Bill')}
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* Pagination */}
                    {totalPages > 1 && (
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '16px' }}>
                            <button disabled={currentPage === 1} onClick={() => setCurrentPage(p => p - 1)} style={{ padding: '8px 16px', borderRadius: '8px', border: '1px solid var(--bg-border)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', cursor: currentPage === 1 ? 'default' : 'pointer' }}>{t('prev', 'Prev')}</button>
                            <span style={{ padding: '8px 16px', fontWeight: 800, color: 'var(--text-primary)' }}>{currentPage} / {totalPages}</span>
                            <button disabled={currentPage === totalPages} onClick={() => setCurrentPage(p => p + 1)} style={{ padding: '8px 16px', borderRadius: '8px', border: '1px solid var(--bg-border)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', cursor: currentPage === totalPages ? 'default' : 'pointer' }}>{t('next', 'Next')}</button>
                        </div>
                    )}
                </div>
            ) : (
                // ANALYTICS VIEW
                <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', backgroundColor: 'var(--bg-card)', padding: '32px', borderRadius: '16px', border: '1px solid var(--bg-border)' }}>
                    
                    {/* Header & Filters */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '16px' }}>
                        <div>
                            <h3 style={{ margin: 0, fontSize: '22px', fontWeight: 900, color: 'var(--text-primary)' }}>{t('sales_performance_analytics', 'Sales & Performance Analytics')}</h3>
                            <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: '14px', fontWeight: 600 }}>{t('sales_analytics_sub', 'Detailed breakdown of revenue, orders, and item popularity.')}</p>
                        </div>
                        
                        <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
                            <select value={analyticsFilter} onChange={e => setAnalyticsFilter(e.target.value)} style={{ padding: '10px 16px', borderRadius: '8px', border: '1px solid var(--bg-border)', backgroundColor: 'var(--bg-base)', color: 'var(--text-primary)', fontWeight: 700, outline: 'none', cursor: 'pointer' }}>
                                <option value="Today">{t('today', 'Today')}</option>
                                <option value="Month">{t('monthly', 'Monthly')}</option>
                                <option value="Year">{t('yearly', 'Yearly')}</option>
                                <option value="Custom">{t('custom_range', 'Custom Range')}</option>
                            </select>

                            {analyticsFilter === 'Month' && (
                                <>
                                    <select value={selectedMonth} onChange={e => setSelectedMonth(e.target.value)} style={{ padding: '10px 16px', borderRadius: '8px', border: '1px solid var(--bg-border)', backgroundColor: 'var(--bg-base)', color: 'var(--text-primary)', fontWeight: 700, outline: 'none', cursor: 'pointer' }}>
                                        {monthsList.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                                    </select>
                                    <select value={selectedYear} onChange={e => setSelectedYear(e.target.value)} style={{ padding: '10px 16px', borderRadius: '8px', border: '1px solid var(--bg-border)', backgroundColor: 'var(--bg-base)', color: 'var(--text-primary)', fontWeight: 700, outline: 'none', cursor: 'pointer' }}>
                                        {uniqueYears.map(y => <option key={y} value={y}>{y}</option>)}
                                    </select>
                                </>
                            )}
                            
                            {analyticsFilter === 'Year' && (
                                <select value={selectedYear} onChange={e => setSelectedYear(e.target.value)} style={{ padding: '10px 16px', borderRadius: '8px', border: '1px solid var(--bg-border)', backgroundColor: 'var(--bg-base)', color: 'var(--text-primary)', fontWeight: 700, outline: 'none', cursor: 'pointer' }}>
                                    {uniqueYears.map(y => <option key={y} value={y}>{y}</option>)}
                                </select>
                            )}

                            {analyticsFilter === 'Custom' && (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <input 
                                        type="date" 
                                        value={startDate} 
                                        onChange={e => setStartDate(e.target.value)} 
                                        style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--bg-border)', backgroundColor: 'var(--bg-base)', color: 'var(--text-primary)', fontWeight: 700, outline: 'none', cursor: 'pointer' }}
                                    />
                                    <span style={{ color: 'var(--text-muted)', fontWeight: 800 }}>{t('to', 'to')}</span>
                                    <input 
                                        type="date" 
                                        value={endDate} 
                                        onChange={e => setEndDate(e.target.value)} 
                                        style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--bg-border)', backgroundColor: 'var(--bg-base)', color: 'var(--text-primary)', fontWeight: 700, outline: 'none', cursor: 'pointer' }}
                                    />
                                </div>
                            )}

                            <button onClick={exportPDF} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 16px', borderRadius: '8px', border: 'none', backgroundColor: '#f43f5e', color: 'white', fontWeight: 800, cursor: 'pointer' }}>
                                <Download size={16} /> {t('export_pdf', 'Export PDF')}
                            </button>
                        </div>
                    </div>

                    <hr style={{ border: 'none', borderTop: '1px solid var(--border-rgba-05)' }} />

                    {/* Analytics Summary Sections */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '24px' }}>
                        
                        {/* Collection Summary */}
                        <div style={{ backgroundColor: 'var(--bg-base)', padding: '24px', borderRadius: '12px', border: '1px solid var(--bg-border)' }}>
                            <h4 style={{ margin: '0 0 16px', fontSize: '15px', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{t('collection_summary', 'Collection Summary')}</h4>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, color: 'var(--text-primary)' }}>
                                    <span>{t('dine_in_collection', 'Restaurant Collection (Dine-In)')}</span>
                                    <span>₹{totalDineInRevenue.toFixed(2)}</span>
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, color: 'var(--text-primary)' }}>
                                    <span>{t('parcel_collection', 'Parcel Collection')}</span>
                                    <span>₹{totalParcelRevenue.toFixed(2)}</span>
                                </div>
                                <div style={{ height: '1px', borderTop: '1px dashed var(--bg-border)', margin: '4px 0' }} />
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, color: 'var(--text-primary)' }}>
                                    <span>{t('cash_collection', 'Cash Collection')}</span>
                                    <span>₹{totalCashRevenue.toFixed(2)}</span>
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, color: 'var(--text-primary)' }}>
                                    <span>{t('online_collection', 'Online Collection')}</span>
                                    <span>₹{totalOnlineRevenue.toFixed(2)}</span>
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 900, color: '#10b981', fontSize: '18px', paddingTop: '12px', borderTop: '1px dashed var(--bg-border)' }}>
                                    <span>{t('total_collection', 'Total Collection')}</span>
                                    <span>₹{grandTotalRevenue.toFixed(2)}</span>
                                </div>
                            </div>
                        </div>

                        {/* Customer Summary */}
                        <div style={{ backgroundColor: 'var(--bg-base)', padding: '24px', borderRadius: '12px', border: '1px solid var(--bg-border)' }}>
                            <h4 style={{ margin: '0 0 16px', fontSize: '15px', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{t('customer_summary', 'Customer Summary')}</h4>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, color: 'var(--text-primary)' }}>
                                    <span>{t('total_dine_in_orders', 'Total Dine-In Orders')}</span>
                                    <span>{dineInBills.length}</span>
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, color: 'var(--text-primary)' }}>
                                    <span>{t('total_parcel_orders', 'Total Parcel Orders')}</span>
                                    <span>{parcelBills.length}</span>
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 900, color: '#0ea5e9', fontSize: '18px', paddingTop: '12px', borderTop: '1px dashed var(--bg-border)' }}>
                                    <span>{t('total_orders_served', 'Total Orders Served')}</span>
                                    <span>{analyticsBills.length}</span>
                                </div>
                            </div>
                        </div>

                        {/* Expense & Net Profit Summary */}
                        <div style={{ backgroundColor: 'var(--bg-base)', padding: '24px', borderRadius: '12px', border: '1px solid var(--bg-border)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                            <div>
                                <h4 style={{ margin: '0 0 16px', fontSize: '15px', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{t('expense_net_profit', 'Expense & Net Profit')}</h4>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, color: 'var(--text-primary)' }}>
                                        <span>{t('gross_collection', 'Gross Collection')}</span>
                                        <span>₹{grandTotalRevenue.toFixed(2)}</span>
                                    </div>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, color: '#f43f5e' }}>
                                        <span>{t('total_expenses', 'Total Expenses')}</span>
                                        <span>− ₹{totalExpenses.toFixed(2)}</span>
                                    </div>
                                    <div style={{ height: '1px', borderTop: '1px dashed var(--bg-border)', margin: '4px 0' }} />
                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 900, color: (grandTotalRevenue - totalExpenses) >= 0 ? '#10b981' : '#f43f5e', fontSize: '18px', paddingTop: '8px' }}>
                                        <span>{t('net_revenue_profit', 'Net Revenue (Profit)')}</span>
                                        <span>₹{(grandTotalRevenue - totalExpenses).toFixed(2)}</span>
                                    </div>
                                </div>
                            </div>
                        </div>

                    </div>

                    {/* Item Sales / Yearly Tables */}
                    {analyticsFilter === 'Year' && (
                        <div style={{ marginTop: '16px' }}>
                            <h4 style={{ margin: '0 0 16px', fontSize: '15px', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{t('yearly_revenue_breakdown', 'Yearly Revenue Breakdown')}</h4>
                            <div style={{ overflowX: 'auto', borderRadius: '12px', border: '1px solid var(--bg-border)' }}>
                                <table style={tableStyle}>
                                    <thead>
                                        <tr>
                                            <th style={thStyle}>{t('month', 'Month')}</th>
                                            <th style={thStyle}>{t('cash_collection', 'Cash Collection')}</th>
                                            <th style={thStyle}>{t('online_collection', 'Online Collection')}</th>
                                            <th style={thStyle}>{t('parcel_revenue', 'Parcel Revenue')}</th>
                                            <th style={thStyle}>{t('dine_in_revenue', 'Dine-In Revenue')}</th>
                                            <th style={thStyle}>{t('total_revenue', 'Total Revenue')}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {yearlyData.map((row, i) => (
                                            <tr key={i}>
                                                <td style={tdStyle}>{t(row.month.toLowerCase(), row.month)}</td>
                                                <td style={tdStyle}>₹{row.cashRev.toFixed(2)}</td>
                                                <td style={tdStyle}>₹{row.onlineRev.toFixed(2)}</td>
                                                <td style={tdStyle}>₹{row.parcelRev.toFixed(2)}</td>
                                                <td style={tdStyle}>₹{row.dineInRev.toFixed(2)}</td>
                                                <td style={{...tdStyle, fontWeight: 900, color: '#10b981'}}>₹{row.totalRev.toFixed(2)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}
                    {(analyticsFilter === 'Today' || analyticsFilter === 'Custom' || analyticsFilter === 'Month') && (
                        <div style={{ marginTop: '16px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                                <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{t('item_sales_summary', 'Item Sales Summary')}</h4>
                                <div style={{ position: 'relative', width: '250px' }}>
                                    <Search style={{ position: 'absolute', top: '10px', left: '12px', color: 'var(--text-muted)' }} size={14} />
                                    <input 
                                        placeholder={t('search_items', 'Search Items...')}
                                        value={itemSearchTerm}
                                        onChange={(e) => setItemSearchTerm(e.target.value)}
                                        style={{width: '100%', backgroundColor: 'var(--bg-base)', border: '1px solid var(--bg-border)', color: 'var(--text-primary)', padding: '8px 12px 8px 36px', borderRadius: '6px', outline: 'none', fontWeight: 600, fontSize: '13px' }}
                                    />
                                </div>
                            </div>
                            <div style={{ overflowX: 'auto', borderRadius: '12px', border: '1px solid var(--bg-border)' }}>
                                <table style={tableStyle}>
                                    <thead>
                                        <tr>
                                            <th style={{...thStyle, cursor: 'pointer'}} onClick={() => handleSort('name')}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>{t('item_name', 'Item Name')} {itemSortConfig.key === 'name' && (itemSortConfig.direction === 'asc' ? <ArrowUp size={12}/> : <ArrowDown size={12}/>)}</div>
                                            </th>
                                            <th style={{...thStyle, cursor: 'pointer'}} onClick={() => handleSort('quantity')}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>{t('quantity_sold', 'Quantity Sold')} {itemSortConfig.key === 'quantity' && (itemSortConfig.direction === 'asc' ? <ArrowUp size={12}/> : <ArrowDown size={12}/>)}</div>
                                            </th>
                                            <th style={{...thStyle, cursor: 'pointer'}} onClick={() => handleSort('revenue')}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>{t('revenue_generated', 'Revenue Generated')} {itemSortConfig.key === 'revenue' && (itemSortConfig.direction === 'asc' ? <ArrowUp size={12}/> : <ArrowDown size={12}/>)}</div>
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {itemSales.length === 0 ? (
                                            <tr>
                                                <td colSpan="3" style={{ textAlign: 'center', padding: '24px', color: 'var(--text-muted)' }}>{t('no_items_sold', 'No items sold in this period.')}</td>
                                            </tr>
                                        ) : (
                                            itemSales.map((item, i) => (
                                                <tr key={i}>
                                                    <td style={tdStyle}>{getItemDisplayName(item)}</td>
                                                    <td style={tdStyle}>{item.quantity}</td>
                                                    <td style={{...tdStyle, color: '#10b981', fontWeight: 800}}>₹{item.revenue.toFixed(2)}</td>
                                                </tr>
                                            ))
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Bill Details Modal */}
            {selectedBill && (
                <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.85)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: isMobile ? '12px' : '40px', backdropFilter: 'blur(16px)' }}>
                <div className="order-modal-container" style={{ width: '100%', maxWidth: '850px', maxHeight: isMobile ? '92vh' : '90vh', backgroundColor: 'var(--bg-card)', borderRadius: isMobile ? '24px' : '40px', overflowY: 'auto', display: 'flex', flexDirection: isMobile ? 'column' : 'row', boxShadow: '0 50px 100px -20px rgba(0,0,0,0.5)', border: '1px solid var(--bg-border)' }}>
                    <div style={{ flex: 1, padding: isMobile ? '20px 16px' : '40px', borderRight: isMobile ? 'none' : '1px solid var(--bg-border)', borderBottom: isMobile ? '1px solid var(--bg-border)' : 'none', backgroundColor: selectedBill.is_paid ? '#10b981' : 'var(--bg-base)', transition: 'all 0.6s', position: 'relative' }}>
                        {selectedBill.is_paid && (
                        <div style={{ position: 'absolute', top: '10%', left: '50%', transform: 'translateX(-50%)', zIndex: 10 }}>
                            <div style={{ backgroundColor: 'var(--bg-card)', padding: '16px', borderRadius: '50%', boxShadow: '0 20px 40px rgba(0,0,0,0.2)' }}>
                                <CheckCircle size={isMobile ? 60 : 100} color="#10b981" />
                            </div>
                        </div>
                        )}
                        <div style={{ textAlign: 'center', marginBottom: '20px', opacity: selectedBill.is_paid ? 0.3 : 1 }}>
                        <h1 style={{ margin: 0, fontWeight: 950, fontSize: isMobile ? '20px' : '28px', color: selectedBill.is_paid ? 'white' : 'var(--text-primary)' }}>{(selectedBill.hotel_name || user?.hotel_name || 'BESTBILL').toUpperCase()}</h1>
                        <div style={{ color: selectedBill.is_paid ? 'white' : 'var(--text-muted)', fontWeight: 800, fontSize: '13px', marginTop: '4px' }}>{selectedBill.hotel_location}</div>
                        </div>
                        
                        <div style={{ borderTop: '2px dashed var(--text-muted)', borderBottom: '2px dashed var(--text-muted)', padding: '12px 0', marginBottom: '20px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 900, color: selectedBill.is_paid ? 'white' : 'var(--text-muted)' }}>
                            <span>TABLE NO: {selectedBill.table_number}</span>
                            <span>BILL NO: #{selectedBill.bill_number || selectedBill.id}</span>
                        </div>
                        <div style={{ fontSize: '12px', color: selectedBill.is_paid ? 'white' : 'var(--text-muted)', marginTop: '4px' }}>DATE: {safeDate(selectedBill.created_at).toLocaleDateString()} {safeDate(selectedBill.created_at).toLocaleTimeString()}</div>
                        </div>

                        <div style={{ marginBottom: '20px' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 60px 40px 75px', borderBottom: '1px dashed var(--text-muted)', paddingBottom: '6px', marginBottom: '10px', fontSize: '11px', fontWeight: 900, color: selectedBill.is_paid ? 'white' : 'var(--text-muted)' }}>
                            <span>{t('item', 'Item')}</span><span style={{ textAlign: 'right' }}>{t('price', 'Price')}</span><span style={{ textAlign: 'right' }}>{t('qty', 'Qty')}</span><span style={{ textAlign: 'right' }}>{t('total', 'Total')}</span>
                        </div>
                        {(selectedBill.items || []).length === 0 ? (
                            <div style={{ textAlign: 'center', padding: '16px 0', color: selectedBill.is_paid ? 'white' : 'var(--text-muted)', fontWeight: 800, fontSize: '13px', fontStyle: 'italic' }}>
                                Item details cleared for performance
                            </div>
                        ) : (
                            (selectedBill.items || []).map((i, idx) => (
                                <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr 60px 40px 75px', fontSize: isMobile ? '13px' : '15px', fontWeight: 800, marginBottom: '6px', color: selectedBill.is_paid ? 'white' : 'var(--text-primary)' }}>
                                <span>{getItemDisplayName(i)}</span><span style={{ textAlign: 'right' }}>₹{Number.isInteger(Number(i.price)) ? Math.round(i.price) : Number(i.price || 0).toFixed(2)}</span><span style={{ textAlign: 'right' }}>{i.quantity}</span><span style={{ textAlign: 'right' }}>₹{(i.price * i.quantity).toFixed(2)}</span>
                                </div>
                            ))
                        )}
                        </div>

                        <div style={{ borderTop: '1px dashed var(--text-muted)', paddingTop: '12px', display: 'flex', flexDirection: 'column', gap: '6px', color: selectedBill.is_paid ? 'white' : 'var(--text-muted)' }}>
                        {((parseFloat(selectedBill.gst || 0) > 0) || (parseFloat(selectedBill.cgst || 0) > 0) || (parseFloat(selectedBill.sgst || 0) > 0) || (parseFloat(selectedBill.discount_percentage || 0) > 0) || (parseFloat(selectedBill.round_off || selectedBill.roundOff || 0) > 0) || Math.abs(parseFloat(selectedBill.subtotal || selectedBill.total_amount || 0) - parseFloat(selectedBill.final_amount || 0)) > 0.01) && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 800 }}><span>{t('subtotal', 'SUBTOTAL')}</span><span>₹{parseFloat(selectedBill.subtotal || selectedBill.total_amount || 0).toFixed(2)}</span></div>
                        )}
                        {parseFloat(selectedBill.gst || 0) > 0 && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 800 }}><span>{t('gst', 'GST')} {selectedBill.gst_percentage ? `(${selectedBill.gst_percentage}%)` : ''}</span><span>₹{parseFloat(selectedBill.gst).toFixed(2)}</span></div>
                        )}
                        {parseFloat(selectedBill.cgst || 0) > 0 && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 800 }}><span>{t('cgst', 'CGST')} {selectedBill.cgst_percentage ? `(${selectedBill.cgst_percentage}%)` : ''}</span><span>₹{parseFloat(selectedBill.cgst).toFixed(2)}</span></div>
                        )}
                        {parseFloat(selectedBill.sgst || 0) > 0 && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 800 }}><span>{t('sgst', 'SGST')} {selectedBill.sgst_percentage ? `(${selectedBill.sgst_percentage}%)` : ''}</span><span>₹{parseFloat(selectedBill.sgst).toFixed(2)}</span></div>
                        )}
                        {((parseFloat(selectedBill.discount_percentage || 0) > 0) || (parseFloat(selectedBill.discount_amount || 0) > 0)) && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 800, color: selectedBill.is_paid ? 'white' : '#ef4444' }}>
                            <span>{t('discount', 'DISCOUNT')} {selectedBill.discount_type === 'amount' ? '(₹)' : `(${parseFloat(selectedBill.discount_percentage || 0)}%)`}</span>
                            <span>-₹{(parseFloat(selectedBill.discount_amount ?? ((parseFloat(selectedBill.subtotal || 0) + parseFloat(selectedBill.gst || 0) + parseFloat(selectedBill.cgst || 0) + parseFloat(selectedBill.sgst || 0)) * (parseFloat(selectedBill.discount_percentage || 0) / 100)))).toFixed(2)}</span>
                        </div>
                        )}
                        {parseFloat(selectedBill.round_off || selectedBill.roundOff || 0) > 0 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 800, color: selectedBill.is_paid ? 'white' : '#10b981' }}>
                            <span>{t('round_off', 'ROUND OFF')}</span>
                            <span>+₹{parseFloat(selectedBill.round_off || selectedBill.roundOff).toFixed(2)}</span>
                        </div>
                        )}
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: isMobile ? '24px' : '42px', fontWeight: 1000, color: selectedBill.is_paid ? 'white' : '#10b981', borderTop: '4px double var(--text-muted)', marginTop: '8px', paddingTop: '8px' }}><span>{t('grand_total', 'TOTAL')}</span><span>₹{parseFloat(selectedBill.final_amount ?? selectedBill.total_amount ?? 0).toFixed(2)}</span></div>
                        </div>

                        {selectedBill.is_paid && (
                          <div style={{ marginTop: '24px', textAlign: 'center', padding: '16px', backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: '16px', color: 'white', fontWeight: 950, fontSize: '16px' }}>
                            {t('successfully_settled', 'SUCCESSFULLY SETTLED')}
                          </div>
                        )}

                        {selectedBill.payment_method?.toLowerCase() === 'partial' ? (
                          <div style={{ marginTop: '16px', padding: '14px 16px', backgroundColor: selectedBill.is_paid ? 'rgba(0,0,0,0.18)' : 'var(--bg-card)', borderRadius: '14px', border: '1px solid rgba(255,255,255,0.25)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            <div style={{ fontSize: '11px', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.05em', color: selectedBill.is_paid ? '#ffffff' : '#8b5cf6' }}>
                              ⚡ {t('partial_payment', 'Partial Payment Breakdown')}
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 800, color: selectedBill.is_paid ? 'white' : 'var(--text-primary)' }}>
                              <span>{t('cash_payment', 'Cash Payment')}:</span>
                              <span>₹{parseFloat(selectedBill.cash_amount || 0).toFixed(2)}</span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 800, color: selectedBill.is_paid ? 'white' : 'var(--text-primary)' }}>
                              <span>{t('online_payment', 'Online Payment')}:</span>
                              <span>₹{parseFloat(selectedBill.online_amount || 0).toFixed(2)}</span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px', fontWeight: 900, borderTop: '1px dashed rgba(255,255,255,0.3)', paddingTop: '6px', color: selectedBill.is_paid ? 'white' : 'var(--text-primary)' }}>
                              <span>{t('total_paid', 'Total Paid')}:</span>
                              <span>₹{(parseFloat(selectedBill.cash_amount || 0) + parseFloat(selectedBill.online_amount || 0)).toFixed(2)}</span>
                            </div>
                          </div>
                        ) : (
                          <div style={{ marginTop: '12px', fontSize: '12px', fontWeight: 800, color: selectedBill.is_paid ? 'white' : 'var(--text-muted)' }}>
                            {t('payment_method', 'Payment Method')}: <strong style={{ textTransform: 'uppercase' }}>{selectedBill.payment_method || 'CASH'}</strong>
                          </div>
                        )}
                    </div>

                    <div style={{ width: isMobile ? '100%' : '380px', padding: isMobile ? '20px 16px' : '40px', backgroundColor: 'var(--bg-card)', display: 'flex', flexDirection: 'column', gap: '20px' }}>
                        <div style={{ textAlign: 'center', backgroundColor: 'white', padding: '16px', borderRadius: '24px', display: 'inline-block', margin: '0 auto' }}>
                          <QRCodeCanvas 
                            id="history-qr-canvas" 
                            value={`upi://pay?pa=${user?.upi_id || ''}&pn=${encodeURIComponent(selectedBill.hotel_name || user?.hotel_name || 'BESTBILL')}&am=${selectedBill.payment_method?.toLowerCase() === 'partial' ? (parseFloat(selectedBill.online_amount || 0) > 0 ? selectedBill.online_amount : selectedBill.final_amount) : selectedBill.final_amount}&cu=INR`} 
                            size={isMobile ? 140 : 180} 
                          />
                          {selectedBill.payment_method?.toLowerCase() === 'partial' && (
                            <div style={{ marginTop: '8px', fontSize: '11px', color: '#0ea5e9', fontWeight: 800 }}>
                              QR: Pay Online Portion ₹{parseFloat(selectedBill.online_amount || 0).toFixed(2)}
                            </div>
                          )}
                        </div>
                        <div style={{ backgroundColor: 'var(--bg-base)', padding: '14px 16px', borderRadius: '16px', display: 'flex', alignItems: 'center', gap: '10px', border: '1px solid var(--bg-border)' }}>
                            <Phone size={18} color="var(--text-muted)" />
                            <input 
                            placeholder={t('customer_mobile', 'Customer Mobile No')} 
                            value={customerPhone} 
                            onChange={(e) => setCustomerPhone(e.target.value)}
                            style={{ border: 'none', width: '100%', outline: 'none', fontWeight: 800, fontSize: '14px', background: 'transparent', color: 'var(--text-primary)' }}
                            />
                        </div>

                        <div style={{ display: 'flex', gap: '10px' }}>
                            <button onClick={printBill} style={{ flex: 1, padding: '14px', borderRadius: '14px', backgroundColor: 'var(--bg-base)', color: 'var(--text-primary)', border: '1px solid var(--bg-border)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', fontWeight: '800', fontSize: '13px' }}>
                                <Printer size={16} /> {t('print', 'Print')}
                            </button>
                            <button onClick={shareViaWhatsApp} style={{ flex: 1, padding: '14px', borderRadius: '14px', backgroundColor: '#10b981', color: 'white', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', fontWeight: '800', fontSize: '13px' }}>
                                <MessageCircle size={16} /> WhatsApp
                            </button>
                        </div>
                        <button onClick={() => setEditingBill(selectedBill)} style={{ width: '100%', padding: '14px', borderRadius: '14px', backgroundColor: 'rgba(245, 158, 11, 0.14)', color: '#d97706', border: '1px solid rgba(245, 158, 11, 0.45)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', fontWeight: '800', fontSize: '14px' }}>
                            <Edit2 size={16} /> {t('edit_bill', 'Edit Bill')}
                        </button>
                        <button onClick={() => setSelectedBill(null)} style={{ width: '100%', padding: '16px', backgroundColor: 'var(--bg-base)', color: 'var(--text-primary)', border: '1px solid var(--bg-border)', borderRadius: '16px', fontWeight: 900, cursor: 'pointer', fontSize: '14px' }}>{t('close', 'CLOSE')}</button>
                    </div>
                </div>
                </div>
            )}

            {editingBill && (
                <EditBillModal
                    bill={editingBill}
                    onClose={() => setEditingBill(null)}
                    onBillUpdated={handleBillUpdated}
                />
            )}
        </div>
    );
};

export default BillingHistory;
