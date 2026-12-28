import React, { useCallback, useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Lock,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Store,
  Wallet as WalletIcon,
  XCircle,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import {
  formatPkr,
  isValidPakistanPhone,
  normalizePakistanPhone,
  sanitizeDocId,
  stripNullish,
} from '../lib/commerce';
import { db } from '../lib/firebase';
import { maskAccountNumber } from '../lib/privacy';
import {
  MAX_WITHDRAWAL_PKR,
  MIN_WITHDRAWAL_PKR,
  PAYOUT_METHOD_META,
  WALLET_TX_META,
  WITHDRAWAL_STATUS_META,
  buildWalletCode,
  buildWalletRegistryKey,
  createIdempotencyKey,
  isValidPersonName,
} from '../lib/wallet';
import type {
  ResellerWalletRecord,
  WalletApplicationRecord,
  WalletTransactionRecord,
  WithdrawalRequestRecord,
} from '../types/kajufa';

const COOLDOWN_KEY = 'kajufa_last_wd_req_ms';
const HIDE_BAL_KEY = 'kajufa_hide_wallet_bal_v1';

export const WalletPage: React.FC = () => {
  const { user, signInWithGoogle, navigate, toast } = useStore();

  const [loading, setLoading] = useState(true);
  const [hideBalance, setHideBalance] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(HIDE_BAL_KEY) === '1';
    } catch {
      return false;
    }
  });
  const toggleHideBalance = () => {
    setHideBalance((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(HIDE_BAL_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };
  const displayAmt = (value: number) => (hideBalance ? 'Rs. ••••••' : formatPkr(value));
  const [wallet, setWallet] = useState<ResellerWalletRecord | null>(null);
  const [application, setApplication] = useState<WalletApplicationRecord | null>(null);
  const [txs, setTxs] = useState<WalletTransactionRecord[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequestRecord[]>([]);

  // Wallet Creation / KYC Form (EasyPaisa / JazzCash ONLY)
  const [cnicFullName, setCnicFullName] = useState('');
  const [accountHolderName, setAccountHolderName] = useState('');
  const [kycMethod, setKycMethod] = useState<'easypaisa' | 'jazzcash'>('easypaisa');
  const [kycNumber, setKycNumber] = useState('');
  const [fineAccepted, setFineAccepted] = useState(false);
  const [kycError, setKycError] = useState('');
  const [kycSubmitting, setKycSubmitting] = useState(false);

  // Withdrawal Form (uses verified locked account — zero re-entry needed)
  const [amountInput, setAmountInput] = useState('');
  const [wdSubmitting, setWdSubmitting] = useState(false);

  // Update Payout Account Modal (requires admin verification before switching)
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [updCnicName, setUpdCnicName] = useState('');
  const [updHolderName, setUpdHolderName] = useState('');
  const [updMethod, setUpdMethod] = useState<'easypaisa' | 'jazzcash'>('easypaisa');
  const [updNumber, setUpdNumber] = useState('');
  const [updError, setUpdError] = useState('');
  const [updSubmitting, setUpdSubmitting] = useState(false);

  const loadWalletData = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [wSnap, appSnap, txSnap, wdSnap] = await Promise.all([
        getDoc(doc(db, 'reseller_wallets', user.uid)),
        getDoc(doc(db, 'wallet_applications', user.uid)),
        getDocs(query(collection(db, 'wallet_transactions'), where('userId', '==', user.uid), limit(50))),
        getDocs(query(collection(db, 'withdrawal_requests'), where('userId', '==', user.uid), limit(30))),
      ]);

      setWallet(wSnap.exists() ? (wSnap.data() as ResellerWalletRecord) : null);
      setApplication(appSnap.exists() ? (appSnap.data() as WalletApplicationRecord) : null);

      const txList = txSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<WalletTransactionRecord, 'id'>),
      }));
      txList.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setTxs(txList);

      const wdList = wdSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<WithdrawalRequestRecord, 'id'>),
      }));
      wdList.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setWithdrawals(wdList);
    } catch (err) {
      console.warn('Wallet load warning:', err);
      toast('Could not refresh wallet right now.', 'info');
    } finally {
      setLoading(false);
    }
  }, [toast, user]);

  useEffect(() => {
    void loadWalletData();
  }, [loadWalletData]);

  // Wallet is considered active only if owner verified it (or legacy existing wallet with no rejected status)
  const isWalletActive = Boolean(
    wallet && wallet.walletStatus !== 'rejected' && wallet.walletStatus !== 'pending_verification'
  );
  const isPendingReview = !isWalletActive && application?.status === 'pending_verification';
  const isAccountUpdatePending = Boolean(
    isWalletActive && application?.status === 'pending_verification' && application?.isAccountUpdate
  );
  const isRejected = !isWalletActive && application?.status === 'rejected';

  const handleCreateWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    setKycError('');
    if (!user || !user.emailVerified) {
      setKycError('Sign in with a verified Kajufa account first.');
      return;
    }

    const cleanCnic = cnicFullName.trim().replace(/\s+/g, ' ');
    const cleanHolder = accountHolderName.trim().replace(/\s+/g, ' ');
    const cleanedNum = normalizePakistanPhone(kycNumber);

    if (!isValidPersonName(cleanCnic)) {
      setKycError('Enter your complete Full Name as on CNIC (first & last name, letters only).');
      return;
    }
    if (!isValidPersonName(cleanHolder)) {
      setKycError('Enter the complete Account Holder Name registered on your EasyPaisa/JazzCash account.');
      return;
    }
    if (!isValidPakistanPhone(cleanedNum)) {
      setKycError('Enter a valid 11-digit Pakistani mobile number (03XX-XXXXXXX).');
      return;
    }
    if (!fineAccepted) {
      setKycError('Please accept the return fine policy to create your reseller wallet.');
      return;
    }

    setKycSubmitting(true);
    try {
      // Step 1: Server-side account format, dummy check & CNIC/Account Holder consistency check
      // (and live bank title inquiry if merchant API credentials are configured)
      const idToken = await user.getIdToken();
      const resp = await fetch('/api/wallet/verify-account', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          payoutMethod: kycMethod,
          cnicFullName: cleanCnic,
          accountHolderName: cleanHolder,
          accountNumber: cleanedNum,
        }),
      });
      const result = (await resp.json()) as {
        ok?: boolean;
        status?: 'verified' | 'pending_verification' | 'rejected';
        liveCheckAvailable?: boolean;
        normalizedNumber?: string;
        summary?: string;
        error?: string;
      };

      if (!resp.ok || !result.ok || result.status === 'rejected') {
        setKycError(result.error || 'Wallet verification rejected. Ensure number and CNIC/account holder names match.');
        return;
      }

      const finalMobile = result.normalizedNumber || cleanedNum.replace(/\D/g, '').replace(/^92/, '0');
      const registryKey = buildWalletRegistryKey(kycMethod, finalMobile);
      const walletCode = buildWalletCode(user.uid, finalMobile);
      const masked = maskAccountNumber(finalMobile);
      const nowIso = new Date().toISOString();

      const kycVaultId = sanitizeDocId(`kyc_${user.uid}_${Date.now()}`);
      const appDoc: WalletApplicationRecord = {
        userId: user.uid,
        walletCode,
        cnicFullName: cleanCnic,
        accountHolderName: cleanHolder,
        payoutMethod: kycMethod,
        accountNumberMasked: masked,
        registryKey,
        vaultDocId: kycVaultId,
        isAccountUpdate: false,
        status: 'pending_verification',
        autoCheckSummary: result.summary || 'Passed format & name consistency check.',
        adminNote: '',
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      // Atomic batch:
      // 1. Lock unique registry entry (fails automatically if another wallet already owns this number!)
      // 2. Store KYC application in pending_verification (client cannot self-verify)
      // 3. Store full number in admin-only payout_account_vault
      // 4. Write append-only audit log
      const batch = writeBatch(db);
      if (!application || application.registryKey !== registryKey) {
        batch.set(doc(db, 'wallet_number_registry', registryKey), {
          ownerUserId: user.uid,
          payoutMethod: kycMethod,
          accountHolderName: cleanHolder,
          walletCode,
          createdAt: nowIso,
        });
      }
      if (application) {
        batch.update(doc(db, 'wallet_applications', user.uid), {
          cnicFullName: cleanCnic,
          accountHolderName: cleanHolder,
          payoutMethod: kycMethod,
          accountNumberMasked: masked,
          registryKey,
          vaultDocId: kycVaultId,
          isAccountUpdate: false,
          status: 'pending_verification',
          autoCheckSummary: result.summary || 'Passed format & name consistency check.',
          adminNote: '',
          updatedAt: nowIso,
        });
      } else {
        batch.set(doc(db, 'wallet_applications', user.uid), stripNullish({ ...appDoc }));
      }
      batch.set(doc(db, 'payout_account_vault', kycVaultId), {
        withdrawalId: kycVaultId,
        userId: user.uid,
        payoutMethod: kycMethod,
        accountTitle: cleanCnic,
        accountHolderName: cleanHolder,
        accountNumber: finalMobile,
        accountNumberLast4: finalMobile.slice(-4),
        createdAt: nowIso,
      });
      batch.set(doc(db, 'audit_logs', sanitizeDocId(`aud-kyc-${user.uid.slice(0, 10)}-${Date.now()}`)), {
        actorId: user.uid,
        action: 'wallet_kyc_submitted',
        targetType: 'wallet_application',
        targetId: user.uid,
        note: `${walletCode} · ${PAYOUT_METHOD_META[kycMethod].label} ${masked} · ${cleanHolder}`,
        createdAt: nowIso,
      });

      await batch.commit();
      setApplication(appDoc);
      toast(
        result.liveCheckAvailable
          ? 'Wallet checks passed! Final activation queued.'
          : 'Wallet submitted for title verification. You will be notified once activated.',
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/permission|exists|already/i.test(msg)) {
        setKycError(
          'Rejected: This EasyPaisa/JazzCash account number is already linked to another Kajufa wallet. Every wallet must use its own unique account number.'
        );
      } else {
        setKycError(msg || 'Could not submit wallet application right now.');
      }
    } finally {
      setKycSubmitting(false);
    }
  };

  const handleRequestWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !wallet || !isWalletActive) return;
    if (wallet.isFrozen) {
      toast('Your wallet is frozen for security review.', 'error');
      return;
    }

    try {
      const lastMs = Number(window.localStorage.getItem(COOLDOWN_KEY) || 0);
      if (Date.now() - lastMs < 60_000) {
        toast('Please wait a minute before submitting another withdrawal request.', 'info');
        return;
      }
    } catch {
      // ignore storage errors
    }

    const amount = Math.round(Number(amountInput));
    if (!Number.isFinite(amount) || amount < MIN_WITHDRAWAL_PKR || amount > MAX_WITHDRAWAL_PKR) {
      toast(`Withdrawal must be between ${formatPkr(MIN_WITHDRAWAL_PKR)} and ${formatPkr(MAX_WITHDRAWAL_PKR)}.`, 'error');
      return;
    }
    if (amount > wallet.availableBalancePkr) {
      toast(`Insufficient available balance (${formatPkr(wallet.availableBalancePkr)}).`, 'error');
      return;
    }
    const pendingCount = withdrawals.filter((w) => w.status === 'pending' || w.status === 'processing').length;
    if (pendingCount >= 3) {
      toast('You already have 3 active withdrawal requests in review.', 'error');
      return;
    }

    const method = wallet.payoutMethod || 'easypaisa';
    const holder = wallet.accountHolderName || wallet.accountTitle || '';
    const masked = wallet.accountNumberMasked || 'Registered';

    setWdSubmitting(true);
    try {
      const nowIso = new Date().toISOString();
      const idempotencyKey = createIdempotencyKey('wd');
      const reqId = sanitizeDocId(`wd-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

      const wdDoc: Omit<WithdrawalRequestRecord, 'id'> = {
        userId: user.uid,
        amountPkr: amount,
        payoutMethod: method,
        accountTitle: holder,
        accountNumberMasked: masked,
        status: 'pending',
        fundsLocked: true,
        transactionRef: '',
        adminNote: '',
        idempotencyKey,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const txDocId = sanitizeDocId(`tx-wd-lock-${reqId}`);
      const lockNote = `Deducted & held for pending withdrawal (${PAYOUT_METHOD_META[method].label} ${masked})`;

      let nextAvailable = wallet.availableBalancePkr - amount;
      let nextLocked = wallet.lockedWithdrawalPkr + amount;

      await runTransaction(db, async (tx) => {
        const wRef = doc(db, 'reseller_wallets', user.uid);
        const wSnap = await tx.get(wRef);
        if (!wSnap.exists()) {
          throw new Error('Wallet record not found. Please contact support.');
        }
        const liveWallet = wSnap.data() as ResellerWalletRecord;
        if (liveWallet.isFrozen) {
          throw new Error('Your wallet is frozen for security review.');
        }
        if (liveWallet.walletStatus && liveWallet.walletStatus !== 'verified') {
          throw new Error('Your wallet must be verified before withdrawing.');
        }
        if (liveWallet.availableBalancePkr < amount) {
          throw new Error(`Insufficient available balance (${formatPkr(liveWallet.availableBalancePkr)}).`);
        }

        nextAvailable = liveWallet.availableBalancePkr - amount;
        nextLocked = liveWallet.lockedWithdrawalPkr + amount;

        tx.update(wRef, {
          availableBalancePkr: nextAvailable,
          lockedWithdrawalPkr: nextLocked,
          updatedAt: nowIso,
        });
        tx.set(doc(db, 'withdrawal_requests', reqId), stripNullish({ ...wdDoc }));
        tx.set(doc(db, 'wallet_transactions', txDocId), {
          userId: user.uid,
          withdrawalId: reqId,
          txType: 'withdrawal_locked',
          amountPkr: amount,
          idempotencyKey: `wd_lock:${idempotencyKey}`,
          note: lockNote,
          createdBy: user.uid,
          createdAt: nowIso,
        });
        tx.set(doc(db, 'audit_logs', sanitizeDocId(`aud-wd-${reqId.slice(-12)}`)), {
          actorId: user.uid,
          action: 'withdrawal_requested',
          targetType: 'withdrawal',
          targetId: reqId,
          note: `${wallet.walletCode || user.uid} · ${formatPkr(amount)} deducted & pending via ${PAYOUT_METHOD_META[method].label} ${masked}`,
          createdAt: nowIso,
        });
      });

      try {
        window.localStorage.setItem(COOLDOWN_KEY, String(Date.now()));
      } catch {
        // ignore
      }

      setWallet((prev) =>
        prev
          ? {
              ...prev,
              availableBalancePkr: nextAvailable,
              lockedWithdrawalPkr: nextLocked,
              updatedAt: nowIso,
            }
          : prev
      );
      setWithdrawals((prev) => [{ id: reqId, ...wdDoc }, ...prev]);
      setTxs((prev) => [
        {
          id: txDocId,
          userId: user.uid,
          withdrawalId: reqId,
          txType: 'withdrawal_locked',
          amountPkr: amount,
          idempotencyKey: `wd_lock:${idempotencyKey}`,
          note: lockNote,
          createdAt: nowIso,
        },
        ...prev,
      ]);
      setAmountInput('');
      toast(`${formatPkr(amount)} deducted & withdrawal request sent as Pending. Rejected requests are refunded automatically.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not submit withdrawal request.', 'error');
    } finally {
      setWdSubmitting(false);
    }
  };

  const openUpdateAccountModal = () => {
    if (!wallet) return;
    setUpdCnicName(wallet.cnicFullName || '');
    setUpdHolderName(wallet.accountHolderName || wallet.accountTitle || '');
    setUpdMethod(wallet.payoutMethod || 'easypaisa');
    setUpdNumber('');
    setUpdError('');
    setUpdateModalOpen(true);
  };

  const handleSubmitAccountUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setUpdError('');
    if (!user || !user.emailVerified || !wallet) {
      setUpdError('Sign in with a verified Kajufa account first.');
      return;
    }

    const cleanCnic = updCnicName.trim().replace(/\s+/g, ' ');
    const cleanHolder = updHolderName.trim().replace(/\s+/g, ' ');
    const cleanedNum = normalizePakistanPhone(updNumber);

    if (!isValidPersonName(cleanCnic)) {
      setUpdError('Enter your complete Full Name as on CNIC (first & last name, letters only).');
      return;
    }
    if (!isValidPersonName(cleanHolder)) {
      setUpdError('Enter the complete Account Holder Name on the new account.');
      return;
    }
    if (!isValidPakistanPhone(cleanedNum)) {
      setUpdError('Enter a valid 11-digit Pakistani mobile number (03XX-XXXXXXX).');
      return;
    }

    setUpdSubmitting(true);
    try {
      const idToken = await user.getIdToken();
      const resp = await fetch('/api/wallet/verify-account', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          payoutMethod: updMethod,
          cnicFullName: cleanCnic,
          accountHolderName: cleanHolder,
          accountNumber: cleanedNum,
        }),
      });
      const result = (await resp.json()) as {
        ok?: boolean;
        status?: 'verified' | 'pending_verification' | 'rejected';
        normalizedNumber?: string;
        summary?: string;
        error?: string;
      };

      if (!resp.ok || !result.ok || result.status === 'rejected') {
        setUpdError(result.error || 'Account update rejected. Ensure number and CNIC/holder names match.');
        return;
      }

      const finalMobile = result.normalizedNumber || cleanedNum.replace(/\D/g, '').replace(/^92/, '0');
      const newRegistryKey = buildWalletRegistryKey(updMethod, finalMobile);
      const walletCode = wallet.walletCode || buildWalletCode(user.uid, finalMobile);
      const masked = maskAccountNumber(finalMobile);
      const nowIso = new Date().toISOString();
      const vaultDocId = sanitizeDocId(`kyc_${user.uid}_${Date.now()}`);

      const updatedApp: WalletApplicationRecord = {
        userId: user.uid,
        walletCode,
        cnicFullName: cleanCnic,
        accountHolderName: cleanHolder,
        payoutMethod: updMethod,
        accountNumberMasked: masked,
        registryKey: newRegistryKey,
        vaultDocId,
        isAccountUpdate: true,
        status: 'pending_verification',
        autoCheckSummary: result.summary || 'Passed format & name consistency check.',
        adminNote: '',
        createdAt: application?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      const batch = writeBatch(db);
      if (newRegistryKey !== wallet.registryKey && newRegistryKey !== application?.registryKey) {
        batch.set(doc(db, 'wallet_number_registry', newRegistryKey), {
          ownerUserId: user.uid,
          payoutMethod: updMethod,
          accountHolderName: cleanHolder,
          walletCode,
          createdAt: nowIso,
        });
      }
      if (application) {
        batch.update(doc(db, 'wallet_applications', user.uid), {
          cnicFullName: cleanCnic,
          accountHolderName: cleanHolder,
          payoutMethod: updMethod,
          accountNumberMasked: masked,
          registryKey: newRegistryKey,
          vaultDocId,
          isAccountUpdate: true,
          status: 'pending_verification',
          autoCheckSummary: result.summary || 'Passed format & name consistency check.',
          adminNote: '',
          updatedAt: nowIso,
        });
      } else {
        batch.set(doc(db, 'wallet_applications', user.uid), stripNullish({ ...updatedApp }));
      }
      batch.set(doc(db, 'payout_account_vault', vaultDocId), {
        withdrawalId: vaultDocId,
        userId: user.uid,
        payoutMethod: updMethod,
        accountTitle: cleanCnic,
        accountHolderName: cleanHolder,
        accountNumber: finalMobile,
        accountNumberLast4: finalMobile.slice(-4),
        createdAt: nowIso,
      });
      batch.set(doc(db, 'audit_logs', sanitizeDocId(`aud-upd-${user.uid.slice(0, 10)}-${Date.now()}`)), {
        actorId: user.uid,
        action: 'wallet_account_update_requested',
        targetType: 'wallet_application',
        targetId: user.uid,
        note: `${walletCode} · Update requested → ${PAYOUT_METHOD_META[updMethod].label} ${masked} · ${cleanHolder}`,
        createdAt: nowIso,
      });

      await batch.commit();
      setApplication(updatedApp);
      setUpdateModalOpen(false);
      setUpdNumber('');
      toast('Account update submitted for admin verification.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/permission|exists|already/i.test(msg)) {
        setUpdError(
          'Rejected: This EasyPaisa/JazzCash number is already linked to another Kajufa wallet.'
        );
      } else {
        setUpdError(msg || 'Could not submit account update right now.');
      }
    } finally {
      setUpdSubmitting(false);
    }
  };

  if (!user) {
    return (
      <main className="max-w-lg mx-auto px-4 py-14 text-center">
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-8 space-y-4">
          <WalletIcon className="h-12 w-12 text-[#F85606] mx-auto" />
          <h1 className="text-xl font-extrabold text-[#0F172A]">Kajufa Reseller Wallet</h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            Sign in first, then create your dedicated reseller wallet linked to your unique EasyPaisa or JazzCash account.
          </p>
          <button
            type="button"
            onClick={signInWithGoogle}
            className="w-full h-11 rounded-lg bg-[#F85606] hover:bg-[#EA580C] text-white text-sm font-bold cursor-pointer"
          >
            Sign In to Continue
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-16 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <button
            type="button"
            onClick={() => navigate('home')}
            className="text-xs font-semibold text-slate-500 hover:text-[#0F172A] inline-flex items-center gap-1 cursor-pointer mb-1"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Store
          </button>
          <h1 className="text-2xl font-extrabold text-[#0F172A] flex items-center gap-2">
            <WalletIcon className="h-6 w-6 text-[#F85606]" />
            Reseller Wallet
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Every reseller wallet is strictly linked to one unique EasyPaisa or JazzCash account &amp; holder name.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('resell')}
            className="h-9 px-3.5 rounded-lg bg-[#F85606] hover:bg-[#EA580C] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Store className="h-3.5 w-3.5" />
            Resell Mode
          </button>
          <button
            type="button"
            onClick={() => void loadWalletData()}
            disabled={loading}
            className="h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Pending Verification State */}
      {isPendingReview && application && (
        <section className="bg-amber-50 border border-amber-200 rounded-2xl p-6 space-y-3">
          <div className="flex items-start gap-3">
            <Clock className="h-6 w-6 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-base font-extrabold text-amber-900">Wallet Title Verification Pending</h2>
              <p className="text-xs text-amber-800 leading-relaxed">
                Your wallet application <span className="font-mono font-bold">{application.walletCode}</span> passed format and name checks. Before activation, Kajufa verifies that the{' '}
                <strong>{PAYOUT_METHOD_META[application.payoutMethod].label}</strong> account number exists and belongs to{' '}
                <strong>{application.accountHolderName}</strong>.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 text-[11px]">
                <div className="rounded-lg bg-white/80 border border-amber-200 p-2.5">
                  <span className="text-slate-500 block">CNIC Name</span>
                  <strong className="text-[#0F172A]">{application.cnicFullName}</strong>
                </div>
                <div className="rounded-lg bg-white/80 border border-amber-200 p-2.5">
                  <span className="text-slate-500 block">Account Holder</span>
                  <strong className="text-[#0F172A]">{application.accountHolderName}</strong>
                </div>
                <div className="rounded-lg bg-white/80 border border-amber-200 p-2.5">
                  <span className="text-slate-500 block">Bank &amp; Number</span>
                  <strong className="text-[#0F172A] font-mono">
                    {PAYOUT_METHOD_META[application.payoutMethod].label} · {application.accountNumberMasked}
                  </strong>
                </div>
              </div>
              {application.autoCheckSummary && (
                <div className="text-[11px] text-amber-700 pt-1">{application.autoCheckSummary}</div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Wallet Creation Form (shown if no wallet exists yet OR previous application was rejected) */}
      {!loading && !isWalletActive && !isPendingReview && (
        <section className="bg-white rounded-2xl border border-[#E2E8F0] p-6 sm:p-7 max-w-2xl space-y-5 shadow-xs">
          {isRejected && application && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-4 flex items-start gap-2.5 text-xs text-[#DC2626]">
              <XCircle className="h-5 w-5 shrink-0 mt-0.5" />
              <div>
                <div className="font-extrabold">Previous Wallet Application Rejected</div>
                <div className="mt-0.5">{application.adminNote || 'Account number or holder name could not be matched.'}</div>
              </div>
            </div>
          )}

          <div>
            <h2 className="text-lg font-extrabold text-[#0F172A]">Create Your Reseller Wallet</h2>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed">
              Your shopping account does <strong>not</strong> auto-create a wallet. To keep every reseller wallet separate and secure, register your own unique <strong>EasyPaisa</strong> or <strong>JazzCash</strong> account matching your CNIC name.
            </p>
          </div>

          {kycError && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-[#DC2626]">
              {kycError}
            </div>
          )}

          <form onSubmit={handleCreateWallet} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Full Name as on CNIC *
                </label>
                <input
                  required
                  value={cnicFullName}
                  onChange={(e) => setCnicFullName(e.target.value)}
                  placeholder="e.g. Muhammad Usman Khan"
                  className="w-full h-10 px-3 rounded-lg border border-[#E2E8F0] text-sm focus:outline-none focus:border-[#F85606]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Account Holder Name *
                </label>
                <input
                  required
                  value={accountHolderName}
                  onChange={(e) => setAccountHolderName(e.target.value)}
                  placeholder="Exact title on EasyPaisa/JazzCash"
                  className="w-full h-10 px-3 rounded-lg border border-[#E2E8F0] text-sm focus:outline-none focus:border-[#F85606]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-2">
                Choose Bank (EasyPaisa or JazzCash Only) *
              </label>
              <div className="grid grid-cols-2 gap-3">
                {(['easypaisa', 'jazzcash'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setKycMethod(m)}
                    className={`h-14 rounded-xl border-2 px-4 flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                      kycMethod === m
                        ? 'border-[#F85606] bg-orange-50/70 text-[#0F172A]'
                        : 'border-[#E2E8F0] bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Smartphone className={`h-5 w-5 shrink-0 ${kycMethod === m ? 'text-[#F85606]' : 'text-slate-400'}`} />
                    <div>
                      <div className="text-sm font-extrabold leading-tight">
                        {m === 'easypaisa' ? 'EasyPaisa' : 'JazzCash'}
                      </div>
                      <div className="text-[10px] text-slate-500">Mobile Wallet</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {kycMethod === 'easypaisa' ? 'EasyPaisa' : 'JazzCash'} Account Number (On Your Name) *
              </label>
              <input
                required
                value={kycNumber}
                onChange={(e) => setKycNumber(e.target.value)}
                placeholder="0300-1234567"
                className="w-full h-10 px-3 rounded-lg border border-[#E2E8F0] text-sm font-mono focus:outline-none focus:border-[#F85606]"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Each account number can only be registered to <strong>one</strong> Kajufa reseller wallet. Duplicate numbers are automatically rejected.
              </p>
            </div>

            <label className="flex items-start gap-2.5 rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={fineAccepted}
                onChange={(e) => setFineAccepted(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#F85606]"
              />
              <span>
                I confirm this account is registered in my own name and agree that if a customer order I book is returned, any applicable <strong>return fine</strong> may be deducted from my Kajufa reseller wallet balance.
              </span>
            </label>

            <button
              type="submit"
              disabled={kycSubmitting}
              className="w-full h-11 rounded-xl bg-[#F85606] hover:bg-[#EA580C] disabled:opacity-50 text-white text-sm font-extrabold cursor-pointer"
            >
              {kycSubmitting ? 'Checking Account Details...' : 'Verify & Create My Wallet'}
            </button>
          </form>
        </section>
      )}

      {/* Active Verified Wallet Dashboard */}
      {isWalletActive && wallet && (
        <>
          {wallet.isFrozen && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 flex items-start gap-2.5 text-xs text-[#DC2626]">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">Wallet Temporarily Frozen</div>
                <div>{wallet.freezeReason || 'Withdrawals are paused during security review.'}</div>
              </div>
            </div>
          )}

          {isAccountUpdatePending && application && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-900">
              <Clock className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
              <div>
                <div className="font-bold">Payout Account Update Pending Admin Verification</div>
                <div>
                  Requested switch to <strong>{PAYOUT_METHOD_META[application.payoutMethod].label} · {application.accountNumberMasked}</strong> ({application.accountHolderName}). Your current verified account stays active until the owner verifies and approves this update.
                </div>
              </div>
            </div>
          )}

          {(wallet.negativeBalanceDuePkr ?? 0) > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
              <div>
                <div className="font-bold">Outstanding Return Fine Due: {formatPkr(wallet.negativeBalanceDuePkr || 0)}</div>
                <div>This amount will be adjusted against future delivered profit releases or admin settlement.</div>
              </div>
            </div>
          )}

          {/* Executive Kajufa-Themed Wallet Balance Card */}
          <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0F172A] via-[#131F38] to-[#1E293B] text-white p-5 sm:p-7 shadow-lg border border-white/10">
            {/* Subtle Kajufa Brand Accent Strip & Glow */}
            <div className="pointer-events-none absolute -top-20 -right-20 h-56 w-56 rounded-full bg-[#F85606]/25 blur-3xl" />
            <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r from-[#F85606] via-[#FB923C] to-[#F85606]/40" />

            <div className="relative flex flex-col gap-5">
              {/* Top row: Brand pill + Verified + Hide/Show toggle */}
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#FB923C]">
                    <WalletIcon className="h-3.5 w-3.5" />
                    Kajufa Reseller Wallet
                  </div>
                  <div className="inline-flex items-center gap-1.5 ml-0 sm:ml-2.5 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-[10px] font-bold text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" />
                    Verified
                  </div>
                </div>

                <button
                  type="button"
                  onClick={toggleHideBalance}
                  aria-label={hideBalance ? 'Show account balance' : 'Hide account balance'}
                  className="h-9 px-3 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                >
                  {hideBalance ? <Eye className="h-4 w-4 text-[#FB923C]" /> : <EyeOff className="h-4 w-4 text-slate-300" />}
                  <span className="hidden sm:inline">{hideBalance ? 'Show Balance' : 'Hide Balance'}</span>
                </button>
              </div>

              {/* Center: Main Available Account Balance */}
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Available Account Balance
                </div>
                <div className="mt-1 text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums text-white">
                  {displayAmt(wallet.availableBalancePkr)}
                </div>
                <div className="mt-1 text-[11px] text-slate-400 tabular-nums">
                  Withdrawable via {wallet.payoutMethod ? PAYOUT_METHOD_META[wallet.payoutMethod].label : 'EasyPaisa / JazzCash'} (Min {formatPkr(MIN_WITHDRAWAL_PKR)})
                </div>
              </div>

              {/* Bottom row: Account Holder, Bank & Masked Number, Wallet ID */}
              <div className="pt-4 border-t border-white/10 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                    Account Holder
                  </div>
                  <div className="mt-0.5 font-bold text-white truncate">
                    {wallet.accountHolderName || wallet.accountTitle || 'Reseller'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                    Linked Account
                  </div>
                  <div className="mt-0.5 font-mono font-semibold text-slate-200">
                    {wallet.payoutMethod ? PAYOUT_METHOD_META[wallet.payoutMethod].label : 'Mobile Wallet'} · {wallet.accountNumberMasked || 'Registered'}
                  </div>
                </div>
                <div className="sm:text-right">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                    Wallet ID
                  </div>
                  <div className="mt-0.5 font-mono font-extrabold text-[#FB923C]">
                    {wallet.walletCode || user.uid.slice(0, 10).toUpperCase()}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Breakdown Summary Cards */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'Pending Profit', value: wallet.pendingBalancePkr, accent: 'text-amber-600' },
              { label: 'Locked Payout', value: wallet.lockedWithdrawalPkr, accent: 'text-sky-600' },
              { label: 'Total Earned', value: wallet.totalEarnedPkr, accent: 'text-[#0F172A]' },
              { label: 'Return Fines', value: wallet.totalFinesPkr ?? 0, accent: 'text-[#DC2626]' },
            ].map((card) => (
              <div key={card.label} className="bg-white rounded-xl border border-[#E2E8F0] p-4 shadow-2xs">
                <div className="text-[11px] font-semibold text-slate-500">{card.label}</div>
                <div className={`mt-1.5 text-lg sm:text-xl font-extrabold tabular-nums ${card.accent}`}>
                  {displayAmt(card.value)}
                </div>
              </div>
            ))}
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Withdrawal Form */}
            <section className="lg:col-span-5 bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-4 self-start">
              <h2 className="text-base font-extrabold text-[#0F172A]">Request Payout</h2>
              <div className="rounded-xl bg-[#F5F6F8] border border-[#E2E8F0] p-3 text-xs flex items-start justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <div className="text-slate-500 font-semibold">Locked Payout Account</div>
                  <div className="font-bold text-[#0F172A] truncate">{wallet.accountHolderName || wallet.accountTitle}</div>
                  <div className="font-mono text-slate-600">
                    {wallet.payoutMethod ? PAYOUT_METHOD_META[wallet.payoutMethod].label : 'EasyPaisa / JazzCash'} · {wallet.accountNumberMasked}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={openUpdateAccountModal}
                  className="shrink-0 h-8 px-2.5 rounded-lg border border-[#0F172A]/20 bg-white hover:bg-slate-100 text-[11px] font-bold text-[#0F172A] cursor-pointer"
                >
                  Update
                </button>
              </div>

              <form onSubmit={handleRequestWithdrawal} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Amount (PKR) · Min {formatPkr(MIN_WITHDRAWAL_PKR)} *
                  </label>
                  <input
                    required
                    type="number"
                    min={MIN_WITHDRAWAL_PKR}
                    max={MAX_WITHDRAWAL_PKR}
                    step={1}
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    placeholder="e.g. 500"
                    className="w-full h-10 px-3 rounded-lg border border-[#E2E8F0] text-sm font-mono focus:outline-none focus:border-[#F85606]"
                  />
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Funds are paid strictly to your verified linked account above. To change this number, click <strong>Update</strong> (admin verification required).
                </p>
                <button
                  type="submit"
                  disabled={wdSubmitting || wallet.isFrozen || wallet.availableBalancePkr < MIN_WITHDRAWAL_PKR}
                  className="w-full h-11 rounded-xl bg-[#F85606] hover:bg-[#EA580C] disabled:bg-slate-300 text-white text-sm font-extrabold cursor-pointer disabled:cursor-not-allowed"
                >
                  {wdSubmitting ? 'Submitting...' : 'Request Withdrawal'}
                </button>
              </form>
            </section>

            {/* Withdrawals & Immutable Ledger */}
            <div className="lg:col-span-7 space-y-5">
              <section className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-3">
                <h2 className="text-base font-extrabold text-[#0F172A]">Withdrawal Requests</h2>
                {withdrawals.length === 0 ? (
                  <p className="text-xs text-slate-500">No withdrawal requests yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {withdrawals.map((wd) => {
                      const meta = WITHDRAWAL_STATUS_META[wd.status];
                      return (
                        <div key={wd.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div>
                            <div className="font-bold text-[#0F172A]">
                              {formatPkr(wd.amountPkr)} · {PAYOUT_METHOD_META[wd.payoutMethod].label}
                            </div>
                            <div className="text-slate-500 font-mono text-[11px]">
                              {wd.accountTitle} · {wd.accountNumberMasked}
                              {wd.transactionRef ? ` · TID: ${wd.transactionRef}` : ''}
                            </div>
                            {wd.adminNote && <div className="text-[11px] text-slate-600 mt-0.5">{wd.adminNote}</div>}
                          </div>
                          <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${meta.className}`}>
                            {meta.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-3">
                <h2 className="text-base font-extrabold text-[#0F172A] flex items-center gap-1.5">
                  <Lock className="h-4 w-4 text-slate-400" />
                  Immutable Profit &amp; Fine Ledger
                </h2>
                {txs.length === 0 ? (
                  <p className="text-xs text-slate-500">No wallet transactions recorded yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {txs.map((tx) => {
                      const meta = WALLET_TX_META[tx.txType] || WALLET_TX_META.admin_adjustment;
                      return (
                        <div key={tx.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <span className={`inline-block px-2 py-0.5 rounded border text-[10px] font-bold ${meta.toneClass}`}>
                              {meta.label}
                            </span>
                            <div className="text-slate-700 mt-1">{tx.note}</div>
                            <div className="text-[10px] text-slate-400 mt-0.5">
                              {new Date(tx.createdAt).toLocaleString('en-PK')}
                            </div>
                          </div>
                          <div className="font-mono font-extrabold text-[#0F172A] shrink-0">
                            {meta.sign !== '•' ? `${meta.sign} ` : ''}
                            {formatPkr(tx.amountPkr)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          </div>
        </>
      )}

      {/* Privacy & Return Fine Policy Notice */}
      <section className="rounded-xl bg-slate-50 border border-[#E2E8F0] p-4 flex items-start gap-2.5 text-[11px] text-slate-600 leading-relaxed">
        <ShieldCheck className="h-4 w-4 text-[#16A34A] shrink-0 mt-0.5" />
        <div>
          <strong className="text-[#0F172A]">Security &amp; Return Fine Policy:</strong> Every reseller wallet requires its own unique EasyPaisa or JazzCash number matching the account holder&rsquo;s CNIC name. Numbers are masked in the interface and stored in a restricted owner-only vault. Balances cannot be edited directly by users. Returned reseller orders carry a return fine deducted from the reseller&rsquo;s wallet by the owner with a permanent ledger record.
        </div>
      </section>
      {/* Update Payout Account Modal (Admin Verification Required) */}
      {updateModalOpen && wallet && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitAccountUpdate}
            className="bg-white rounded-2xl border border-[#E2E8F0] max-w-md w-full p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold text-[#F85606] uppercase">Security Verification Required</div>
                <h3 className="text-base font-extrabold text-[#0F172A]">Update Payout Account</h3>
              </div>
              <button
                type="button"
                onClick={() => setUpdateModalOpen(false)}
                aria-label="Close update account modal"
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <XCircle className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-[11px] text-amber-900">
              Your updated EasyPaisa/JazzCash account requires <strong>owner verification</strong> before future withdrawals switch to the new number.
            </div>

            {updError && (
              <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-[#DC2626]">
                {updError}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name as on CNIC *</label>
              <input
                required
                value={updCnicName}
                onChange={(e) => setUpdCnicName(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#E2E8F0] text-sm focus:outline-none focus:border-[#F85606]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Account Holder Name *</label>
              <input
                required
                value={updHolderName}
                onChange={(e) => setUpdHolderName(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#E2E8F0] text-sm focus:outline-none focus:border-[#F85606]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {(['easypaisa', 'jazzcash'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setUpdMethod(m)}
                  className={`h-11 rounded-xl border-2 px-3 text-xs font-extrabold cursor-pointer ${
                    updMethod === m
                      ? 'border-[#F85606] bg-orange-50 text-[#0F172A]'
                      : 'border-[#E2E8F0] bg-white text-slate-600'
                  }`}
                >
                  {m === 'easypaisa' ? 'EasyPaisa' : 'JazzCash'}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">New Account Number (03XX-XXXXXXX) *</label>
              <input
                required
                value={updNumber}
                onChange={(e) => setUpdNumber(e.target.value)}
                placeholder="0300-1234567"
                className="w-full h-10 px-3 rounded-lg border border-[#E2E8F0] text-sm font-mono focus:outline-none focus:border-[#F85606]"
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setUpdateModalOpen(false)}
                className="flex-1 h-10 rounded-xl border border-[#E2E8F0] text-xs font-bold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={updSubmitting}
                className="flex-1 h-10 rounded-xl bg-[#F85606] hover:bg-[#EA580C] disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer"
              >
                {updSubmitting ? 'Submitting...' : 'Submit for Verification'}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
};
