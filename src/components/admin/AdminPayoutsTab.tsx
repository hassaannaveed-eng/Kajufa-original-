import React, { useCallback, useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  updateDoc,
} from 'firebase/firestore';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Eye,
  Lock,
  RefreshCw,
  Shield,
  Unlock,
  X,
  XCircle,
} from 'lucide-react';
import { formatPkr, sanitizeDocId, stripNullish } from '../../lib/commerce';
import { db } from '../../lib/firebase';
import { PAYOUT_METHOD_META, WITHDRAWAL_STATUS_META } from '../../lib/wallet';
import type {
  AuditLogRecord,
  ResellerWalletRecord,
  WalletApplicationRecord,
  WithdrawalRequestRecord,
} from '../../types/kajufa';

interface AdminPayoutsTabProps {
  adminUid: string;
  toast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onPendingCountChange?: (count: number) => void;
}

export const AdminPayoutsTab: React.FC<AdminPayoutsTabProps> = ({
  adminUid,
  toast,
  onPendingCountChange,
}) => {
  const [loading, setLoading] = useState(true);
  const [applications, setApplications] = useState<WalletApplicationRecord[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequestRecord[]>([]);
  const [wallets, setWallets] = useState<ResellerWalletRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [tidMap, setTidMap] = useState<Record<string, string>>({});
  const [noteMap, setNoteMap] = useState<Record<string, string>>({});
  const [kycNoteMap, setKycNoteMap] = useState<Record<string, string>>({});
  const [revealedNumbers, setRevealedNumbers] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  // Edit Wallet / Return Fine Modal
  const [editingWallet, setEditingWallet] = useState<ResellerWalletRecord | null>(null);
  const [adjustMode, setAdjustMode] = useState<'return_fine' | 'credit_available' | 'set_available' | 'set_pending'>('return_fine');
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustOrderRef, setAdjustOrderRef] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjustBusy, setAdjustBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [appSnap, wdSnap, wSnap, aSnap] = await Promise.all([
        getDocs(query(collection(db, 'wallet_applications'), limit(60))),
        getDocs(query(collection(db, 'withdrawal_requests'), limit(60))),
        getDocs(query(collection(db, 'reseller_wallets'), limit(60))),
        getDocs(query(collection(db, 'audit_logs'), limit(80))),
      ]);

      const appList = appSnap.docs.map((d) => d.data() as WalletApplicationRecord);
      appList.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setApplications(appList);

      const wdList = wdSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<WithdrawalRequestRecord, 'id'>),
      }));
      wdList.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setWithdrawals(wdList);

      const wList = wSnap.docs.map((d) => d.data() as ResellerWalletRecord);
      wList.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      setWallets(wList);

      const aList = aSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<AuditLogRecord, 'id'>),
      }));
      aList.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setAuditLogs(aList);
    } catch (err) {
      console.warn('Admin payouts load error:', err);
      toast('Could not load payout & wallet queue.', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (!onPendingCountChange || loading) return;
    const pendingAppsCount = applications.filter((a) => a.status === 'pending_verification').length;
    const pendingWdCount = withdrawals.filter(
      (w) => w.status === 'pending' || w.status === 'processing'
    ).length;
    onPendingCountChange(pendingAppsCount + pendingWdCount);
  }, [applications, loading, onPendingCountChange, withdrawals]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleRevealVaultNumber = async (vaultDocId: string, label: string) => {
    try {
      const snap = await getDoc(doc(db, 'payout_account_vault', sanitizeDocId(vaultDocId)));
      if (!snap.exists()) {
        toast('Vault record not found.', 'error');
        return;
      }
      const num = String(snap.data()?.accountNumber || '');
      setRevealedNumbers((prev) => ({ ...prev, [vaultDocId]: num }));
      await runTransaction(db, async (tx) => {
        tx.set(doc(db, 'audit_logs', sanitizeDocId(`aud-pii-${Date.now()}`)), {
          actorId: adminUid,
          action: 'vault_number_viewed',
          targetType: 'payout_vault',
          targetId: sanitizeDocId(vaultDocId),
          note: `Viewed ${label} account number for verification/payout`,
          createdAt: new Date().toISOString(),
        });
      });
    } catch {
      toast('Could not reveal vault account number.', 'error');
    }
  };

  const handleReviewApplication = async (app: WalletApplicationRecord, decision: 'verified' | 'rejected') => {
    const note = (kycNoteMap[app.userId] || '').trim();
    if (decision === 'rejected' && note.length < 4) {
      toast('Enter a brief rejection reason (e.g. account title mismatch).', 'error');
      return;
    }

    setBusyId(`kyc_${app.userId}`);
    try {
      const nowIso = new Date().toISOString();
      await runTransaction(db, async (tx) => {
        const appRef = doc(db, 'wallet_applications', app.userId);
        const wRef = doc(db, 'reseller_wallets', app.userId);
        const existingW = await tx.get(wRef);

        tx.update(appRef, {
          status: decision,
          adminNote: note || (decision === 'verified' ? 'Account title verified and activated' : ''),
          reviewedBy: adminUid,
          reviewedAt: nowIso,
          updatedAt: nowIso,
        });

        if (decision === 'verified') {
          const baseW: ResellerWalletRecord = existingW.exists()
            ? (existingW.data() as ResellerWalletRecord)
            : {
                userId: app.userId,
                availableBalancePkr: 0,
                pendingBalancePkr: 0,
                lockedWithdrawalPkr: 0,
                totalEarnedPkr: 0,
                totalWithdrawnPkr: 0,
                totalFinesPkr: 0,
                negativeBalanceDuePkr: 0,
                isFrozen: false,
              };
          tx.set(
            wRef,
            stripNullish({
              ...baseW,
              walletCode: app.walletCode,
              walletStatus: 'verified',
              payoutMethod: app.payoutMethod,
              cnicFullName: app.cnicFullName,
              accountHolderName: app.accountHolderName,
              accountTitle: app.accountHolderName,
              accountNumberMasked: app.accountNumberMasked,
              registryKey: app.registryKey,
              verificationNote: note || 'Verified by owner',
              verifiedAt: nowIso,
              updatedAt: nowIso,
            })
          );
        }

        tx.set(doc(db, 'audit_logs', sanitizeDocId(`aud-kyc-${decision}-${app.userId.slice(0, 8)}-${Date.now()}`)), {
          actorId: adminUid,
          action: decision === 'verified' ? 'wallet_kyc_approved' : 'wallet_kyc_rejected',
          targetType: 'wallet_application',
          targetId: app.userId,
          note: `${app.walletCode || ''} · ${app.accountHolderName} (${app.accountNumberMasked})${note ? ` · ${note}` : ''}`,
          createdAt: nowIso,
        });
      });

      toast(
        decision === 'verified'
          ? `Wallet ${app.walletCode || ''} approved & activated!`
          : 'Wallet application rejected.',
        'success'
      );
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update application.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleApplyWalletAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingWallet) return;
    const rawAmt = Math.round(Number(adjustAmount));
    if (!Number.isFinite(rawAmt) || rawAmt < 0 || (adjustMode !== 'set_available' && adjustMode !== 'set_pending' && rawAmt <= 0)) {
      toast('Enter a valid PKR amount.', 'error');
      return;
    }
    if (adjustReason.trim().length < 4) {
      toast('Enter a clear reason for this wallet edit / fine.', 'error');
      return;
    }

    setAdjustBusy(true);
    try {
      const nowIso = new Date().toISOString();
      const targetUid = editingWallet.userId;
      await runTransaction(db, async (tx) => {
        const wRef = doc(db, 'reseller_wallets', targetUid);
        const wSnap = await tx.get(wRef);
        if (!wSnap.exists()) throw new Error('Wallet no longer exists.');
        const current = wSnap.data() as ResellerWalletRecord;

        let nextAvailable = current.availableBalancePkr;
        let nextPending = current.pendingBalancePkr;
        let nextFines = current.totalFinesPkr ?? 0;
        let nextDue = current.negativeBalanceDuePkr ?? 0;
        let txType: 'return_fine' | 'admin_adjustment' = 'admin_adjustment';
        let ledgerAmount = Math.max(1, rawAmt);
        let note = '';

        if (adjustMode === 'return_fine') {
          txType = 'return_fine';
          const deductedFromAvail = Math.min(current.availableBalancePkr, rawAmt);
          const shortfall = Math.max(0, rawAmt - deductedFromAvail);
          nextAvailable = current.availableBalancePkr - deductedFromAvail;
          nextFines = nextFines + rawAmt;
          nextDue = nextDue + shortfall;
          ledgerAmount = rawAmt;
          note = `Return fine ${adjustOrderRef.trim() ? `(${adjustOrderRef.trim()}) ` : ''}— ${adjustReason.trim()}${
            shortfall > 0 ? ` [Deducted ${formatPkr(deductedFromAvail)}, Due ${formatPkr(shortfall)}]` : ''
          }`;
        } else if (adjustMode === 'credit_available') {
          nextAvailable = current.availableBalancePkr + rawAmt;
          ledgerAmount = rawAmt;
          note = `Credited ${formatPkr(rawAmt)} to Available — ${adjustReason.trim()}`;
        } else if (adjustMode === 'set_available') {
          nextAvailable = rawAmt;
          ledgerAmount = Math.max(1, Math.abs(rawAmt - current.availableBalancePkr));
          note = `Available balance set ${formatPkr(current.availableBalancePkr)} → ${formatPkr(rawAmt)} — ${adjustReason.trim()}`;
        } else {
          nextPending = rawAmt;
          ledgerAmount = Math.max(1, Math.abs(rawAmt - current.pendingBalancePkr));
          note = `Pending balance set ${formatPkr(current.pendingBalancePkr)} → ${formatPkr(rawAmt)} — ${adjustReason.trim()}`;
        }

        tx.set(
          wRef,
          stripNullish({
            ...current,
            availableBalancePkr: nextAvailable,
            pendingBalancePkr: nextPending,
            totalFinesPkr: nextFines,
            negativeBalanceDuePkr: nextDue,
            updatedAt: nowIso,
          })
        );

        const txId = sanitizeDocId(`tx-${txType === 'return_fine' ? 'fine' : 'adj'}-${targetUid.slice(0, 8)}-${Date.now()}`);
        tx.set(doc(db, 'wallet_transactions', txId), {
          userId: targetUid,
          txType,
          amountPkr: ledgerAmount,
          idempotencyKey: `${txType}:${txId}`,
          note: note.slice(0, 390),
          createdBy: adminUid,
          createdAt: nowIso,
        });

        tx.set(doc(db, 'audit_logs', sanitizeDocId(`aud-${txId}`)), {
          actorId: adminUid,
          action: txType === 'return_fine' ? 'return_fine_applied' : 'wallet_balance_edited',
          targetType: 'wallet',
          targetId: targetUid,
          note: `${current.walletCode || targetUid.slice(0, 10)} · ${note}`.slice(0, 390),
          createdAt: nowIso,
        });
      });

      toast(adjustMode === 'return_fine' ? 'Return fine applied & recorded.' : 'Wallet balance updated.', 'success');
      setEditingWallet(null);
      setAdjustAmount('');
      setAdjustOrderRef('');
      setAdjustReason('');
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update wallet.', 'error');
    } finally {
      setAdjustBusy(false);
    }
  };

  const handleResolveWithdrawal = async (
    wd: WithdrawalRequestRecord,
    action: 'processing' | 'paid' | 'rejected'
  ) => {
    const tid = (tidMap[wd.id] || '').trim();
    const note = (noteMap[wd.id] || '').trim();
    if (action === 'paid' && tid.length < 4) {
      toast('Enter a valid Transaction Reference / TID before marking paid.', 'error');
      return;
    }

    setBusyId(wd.id);
    try {
      const nowIso = new Date().toISOString();
      await runTransaction(db, async (tx) => {
        const wdRef = doc(db, 'withdrawal_requests', wd.id);
        const wRef = doc(db, 'reseller_wallets', wd.userId);
        const wdSnap = await tx.get(wdRef);
        const wSnap = await tx.get(wRef);

        if (!wdSnap.exists()) throw new Error('Withdrawal request missing.');
        const currentWd = wdSnap.data() as WithdrawalRequestRecord;
        if (currentWd.status === 'paid' || currentWd.status === 'rejected') {
          throw new Error(`Already finalized (${currentWd.status}).`);
        }

        const wData: ResellerWalletRecord = wSnap.exists()
          ? (wSnap.data() as ResellerWalletRecord)
          : {
              userId: wd.userId,
              availableBalancePkr: 0,
              pendingBalancePkr: 0,
              lockedWithdrawalPkr: 0,
              totalEarnedPkr: 0,
              totalWithdrawnPkr: 0,
              isFrozen: false,
            };

        if (action === 'processing') {
          if (currentWd.status === 'pending' && currentWd.fundsLocked !== true) {
            if (wData.availableBalancePkr < wd.amountPkr) {
              throw new Error('Wallet available balance is lower than this request.');
            }
            tx.set(
              wRef,
              stripNullish({
                ...wData,
                availableBalancePkr: wData.availableBalancePkr - wd.amountPkr,
                lockedWithdrawalPkr: wData.lockedWithdrawalPkr + wd.amountPkr,
                updatedAt: nowIso,
              })
            );
            tx.set(doc(db, 'wallet_transactions', sanitizeDocId(`tx-wd-lock-${wd.id}`)), {
              userId: wd.userId,
              withdrawalId: wd.id,
              txType: 'withdrawal_locked',
              amountPkr: wd.amountPkr,
              idempotencyKey: `wd_lock:${wd.idempotencyKey}`,
              note: `Locked for payout (${PAYOUT_METHOD_META[wd.payoutMethod].label} ${wd.accountNumberMasked})`,
              createdBy: adminUid,
              createdAt: nowIso,
            });
          }
          tx.update(wdRef, {
            status: 'processing',
            fundsLocked: true,
            adminNote: note,
            processedBy: adminUid,
            updatedAt: nowIso,
          });
        } else if (action === 'paid') {
          const fromLocked =
            (currentWd.fundsLocked === true || currentWd.status === 'processing') &&
            wData.lockedWithdrawalPkr >= wd.amountPkr;
          if (!fromLocked && wData.availableBalancePkr < wd.amountPkr) {
            throw new Error('Insufficient balance to finalize payout.');
          }
          tx.set(
            wRef,
            stripNullish({
              ...wData,
              availableBalancePkr: fromLocked
                ? wData.availableBalancePkr
                : wData.availableBalancePkr - wd.amountPkr,
              lockedWithdrawalPkr: fromLocked
                ? wData.lockedWithdrawalPkr - wd.amountPkr
                : wData.lockedWithdrawalPkr,
              totalWithdrawnPkr: wData.totalWithdrawnPkr + wd.amountPkr,
              updatedAt: nowIso,
            })
          );
          tx.update(wdRef, {
            status: 'paid',
            fundsLocked: false,
            transactionRef: tid,
            adminNote: note,
            processedBy: adminUid,
            processedAt: nowIso,
            updatedAt: nowIso,
          });
          tx.set(doc(db, 'wallet_transactions', sanitizeDocId(`tx-wd-paid-${wd.id}`)), {
            userId: wd.userId,
            withdrawalId: wd.id,
            txType: 'withdrawal_paid',
            amountPkr: wd.amountPkr,
            idempotencyKey: `wd_paid:${wd.id}`,
            note: `Paid via ${PAYOUT_METHOD_META[wd.payoutMethod].label} · TID ${tid}`,
            createdBy: adminUid,
            createdAt: nowIso,
          });
        } else {
          const wasLocked =
            (currentWd.fundsLocked === true || currentWd.status === 'processing') &&
            wData.lockedWithdrawalPkr >= wd.amountPkr;
          if (wasLocked) {
            tx.set(
              wRef,
              stripNullish({
                ...wData,
                lockedWithdrawalPkr: wData.lockedWithdrawalPkr - wd.amountPkr,
                availableBalancePkr: wData.availableBalancePkr + wd.amountPkr,
                updatedAt: nowIso,
              })
            );
            tx.set(doc(db, 'wallet_transactions', sanitizeDocId(`tx-wd-ref-${wd.id}`)), {
              userId: wd.userId,
              withdrawalId: wd.id,
              txType: 'withdrawal_refunded',
              amountPkr: wd.amountPkr,
              idempotencyKey: `wd_refund:${wd.id}`,
              note: `Withdrawal rejected & refunded to wallet (${note || 'Admin review'})`,
              createdBy: adminUid,
              createdAt: nowIso,
            });
          }
          tx.update(wdRef, {
            status: 'rejected',
            fundsLocked: false,
            adminNote: note || 'Rejected during review',
            processedBy: adminUid,
            processedAt: nowIso,
            updatedAt: nowIso,
          });
        }

        tx.set(doc(db, 'audit_logs', sanitizeDocId(`aud-${action}-${wd.id}-${Date.now()}`)), {
          actorId: adminUid,
          action: `withdrawal_${action}`,
          targetType: 'withdrawal',
          targetId: wd.id,
          note: `${formatPkr(wd.amountPkr)}${tid ? ` · TID ${tid}` : ''}${note ? ` · ${note}` : ''}`,
          createdAt: nowIso,
        });
      });

      toast(`Withdrawal marked ${action}.`, 'success');
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update withdrawal.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleFreeze = async (w: ResellerWalletRecord) => {
    setBusyId(w.userId);
    try {
      const nextFrozen = !w.isFrozen;
      const nowIso = new Date().toISOString();
      await updateDoc(doc(db, 'reseller_wallets', w.userId), {
        isFrozen: nextFrozen,
        freezeReason: nextFrozen ? 'Frozen by owner for security review' : '',
        updatedAt: nowIso,
      });
      await runTransaction(db, async (tx) => {
        tx.set(doc(db, 'audit_logs', sanitizeDocId(`aud-frz-${w.userId.slice(0, 12)}-${Date.now()}`)), {
          actorId: adminUid,
          action: nextFrozen ? 'wallet_frozen' : 'wallet_unfrozen',
          targetType: 'wallet',
          targetId: w.userId,
          note: `${w.walletCode || w.userId.slice(0, 10)} · ${nextFrozen ? 'Frozen' : 'Unfrozen'}`,
          createdAt: nowIso,
        });
      });
      toast(nextFrozen ? 'Wallet frozen.' : 'Wallet unfrozen.', 'success');
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update wallet status.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const pendingApps = applications.filter((a) => a.status === 'pending_verification');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#0F172A] flex items-center gap-2">
            <Shield className="h-6 w-6 text-[#F85606]" />
            Payouts, Wallet KYC &amp; Return Fines
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Verify unique EasyPaisa/JazzCash wallets, apply return fines, edit balances, approve payouts &amp; inspect audit trail.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="h-9 px-3.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#0F172A] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* 1. Wallet Creation / KYC Verification Queue */}
      <section className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-extrabold text-[#0F172A]">
            1. Wallet Verification Requests ({pendingApps.length} pending)
          </h2>
        </div>

        {applications.length === 0 ? (
          <p className="text-xs text-slate-500">No wallet creation applications yet.</p>
        ) : (
          <div className="space-y-3">
            {applications.map((app) => {
              const vaultId = app.vaultDocId || sanitizeDocId(`kyc_${app.userId}`);
              const revealed = revealedNumbers[vaultId];
              const isBusy = busyId === `kyc_${app.userId}`;
              return (
                <div key={app.userId} className="rounded-xl border border-[#E2E8F0] p-4 space-y-3 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="font-extrabold text-[#0F172A] flex flex-wrap items-center gap-1.5">
                        <span>{app.walletCode || 'Wallet'} · {PAYOUT_METHOD_META[app.payoutMethod].label}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase ${
                            app.isAccountUpdate
                              ? 'bg-sky-50 text-sky-700 border-sky-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          {app.isAccountUpdate ? 'Account Update' : 'New Wallet'}
                        </span>
                      </div>
                      <div className="text-slate-600 mt-0.5">
                        CNIC Name: <strong>{app.cnicFullName}</strong> · Holder Name: <strong>{app.accountHolderName}</strong>
                      </div>
                      <div className="font-mono text-slate-600 mt-0.5 flex flex-wrap items-center gap-2">
                        <span>Number: {revealed || app.accountNumberMasked}</span>
                        {!revealed && (
                          <button
                            type="button"
                            onClick={() => void handleRevealVaultNumber(vaultId, app.accountHolderName)}
                            className="text-[11px] font-sans font-bold text-[#F85606] hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="h-3 w-3" />
                            Reveal (Logged)
                          </button>
                        )}
                      </div>
                      {app.autoCheckSummary && (
                        <div className="text-[11px] text-slate-500 mt-1">{app.autoCheckSummary}</div>
                      )}
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                        app.status === 'verified'
                          ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                          : app.status === 'rejected'
                            ? 'bg-rose-50 text-[#DC2626] border-rose-200'
                            : 'bg-amber-50 text-amber-700 border-amber-200'
                      }`}
                    >
                      {app.status}
                    </span>
                  </div>

                  {app.status === 'pending_verification' && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                      <input
                        value={kycNoteMap[app.userId] || ''}
                        onChange={(e) => setKycNoteMap((prev) => ({ ...prev, [app.userId]: e.target.value }))}
                        placeholder="Note / rejection reason (required if rejecting)"
                        className="flex-1 min-w-[200px] h-8 px-3 rounded-lg border border-[#E2E8F0] text-xs"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleReviewApplication(app, 'verified')}
                        className="h-8 px-3 rounded-lg bg-[#16A34A] hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Approve &amp; Activate
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleReviewApplication(app, 'rejected')}
                        className="h-8 px-3 rounded-lg bg-[#DC2626] hover:bg-rose-700 text-white font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. Reseller Wallets Overview + Edit / Return Fine */}
      <section className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-4">
        <h2 className="text-base font-extrabold text-[#0F172A]">
          2. Reseller Wallets — View, Edit &amp; Apply Return Fines ({wallets.length})
        </h2>

        {wallets.length === 0 ? (
          <p className="text-xs text-slate-500">No active reseller wallets yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left min-w-[780px]">
              <thead className="text-[11px] uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-2 pr-3">Wallet ID / Holder</th>
                  <th className="py-2 pr-3">Account</th>
                  <th className="py-2 pr-3 text-right">Available</th>
                  <th className="py-2 pr-3 text-right">Pending</th>
                  <th className="py-2 pr-3 text-right">Fines / Due</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {wallets.map((w) => (
                  <tr key={w.userId}>
                    <td className="py-2.5 pr-3">
                      <div className="font-mono font-bold text-[#0F172A]">{w.walletCode || w.userId.slice(0, 10)}</div>
                      <div className="text-slate-600">{w.accountHolderName || w.accountTitle || '—'}</div>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-slate-600">
                      {w.payoutMethod ? PAYOUT_METHOD_META[w.payoutMethod].label : '—'}
                      <div>{w.accountNumberMasked || '—'}</div>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-bold text-[#16A34A]">
                      {formatPkr(w.availableBalancePkr)}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono text-amber-700">
                      {formatPkr(w.pendingBalancePkr)}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">
                      <div className="text-[#DC2626] font-bold">{formatPkr(w.totalFinesPkr ?? 0)}</div>
                      {(w.negativeBalanceDuePkr ?? 0) > 0 && (
                        <div className="text-[10px] text-amber-700 font-semibold">Due: {formatPkr(w.negativeBalanceDuePkr || 0)}</div>
                      )}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                        w.isFrozen ? 'bg-rose-50 text-[#DC2626] border-rose-200' : 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                      }`}>
                        {w.isFrozen ? 'Frozen' : 'Active'}
                      </span>
                    </td>
                    <td className="py-2.5 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingWallet(w);
                          setAdjustMode('return_fine');
                          setAdjustAmount('');
                          setAdjustOrderRef('');
                          setAdjustReason('');
                        }}
                        className="h-7 px-2.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="h-3 w-3" />
                        Edit / Fine
                      </button>
                      <button
                        type="button"
                        disabled={busyId === w.userId}
                        onClick={() => void handleToggleFreeze(w)}
                        className="h-7 px-2.5 rounded-lg border border-[#E2E8F0] hover:bg-slate-50 font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        {w.isFrozen ? <Unlock className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                        {w.isFrozen ? 'Unfreeze' : 'Freeze'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 3. Withdrawal Queue */}
      <section className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-4">
        <h2 className="text-base font-extrabold text-[#0F172A]">3. Withdrawal Queue ({withdrawals.length})</h2>
        {withdrawals.length === 0 ? (
          <p className="text-xs text-slate-500">No withdrawal requests yet.</p>
        ) : (
          <div className="space-y-3">
            {withdrawals.map((wd) => {
              const meta = WITHDRAWAL_STATUS_META[wd.status];
              const isFinal = wd.status === 'paid' || wd.status === 'rejected';
              const revealed = revealedNumbers[wd.id];
              return (
                <div key={wd.id} className="rounded-xl border border-[#E2E8F0] p-4 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="font-extrabold text-[#0F172A]">
                        {formatPkr(wd.amountPkr)} · {PAYOUT_METHOD_META[wd.payoutMethod].label}
                      </div>
                      <div className="font-mono text-slate-600 mt-0.5 flex flex-wrap items-center gap-2">
                        <span>{wd.accountTitle} · {revealed || wd.accountNumberMasked}</span>
                        {!revealed && (
                          <button
                            type="button"
                            onClick={() => void handleRevealVaultNumber(wd.id, wd.accountTitle)}
                            className="text-[11px] font-sans font-bold text-[#F85606] hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="h-3 w-3" />
                            Reveal
                          </button>
                        )}
                      </div>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${meta.className}`}>
                      {meta.label}
                    </span>
                  </div>

                  {!isFinal && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                      <input
                        value={tidMap[wd.id] || ''}
                        onChange={(e) => setTidMap((p) => ({ ...p, [wd.id]: e.target.value }))}
                        placeholder="TID / Reference (required to mark paid)"
                        className="h-8 px-3 rounded-lg border border-[#E2E8F0] text-xs font-mono"
                      />
                      <input
                        value={noteMap[wd.id] || ''}
                        onChange={(e) => setNoteMap((p) => ({ ...p, [wd.id]: e.target.value }))}
                        placeholder="Admin note"
                        className="flex-1 min-w-[140px] h-8 px-3 rounded-lg border border-[#E2E8F0] text-xs"
                      />
                      {wd.status === 'pending' && (
                        <button
                          type="button"
                          disabled={busyId === wd.id}
                          onClick={() => void handleResolveWithdrawal(wd, 'processing')}
                          className="h-8 px-3 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-bold cursor-pointer"
                        >
                          Lock &amp; Process
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === wd.id}
                        onClick={() => void handleResolveWithdrawal(wd, 'paid')}
                        className="h-8 px-3 rounded-lg bg-[#16A34A] hover:bg-emerald-700 text-white font-bold cursor-pointer"
                      >
                        Mark Paid
                      </button>
                      <button
                        type="button"
                        disabled={busyId === wd.id}
                        onClick={() => void handleResolveWithdrawal(wd, 'rejected')}
                        className="h-8 px-3 rounded-lg bg-[#DC2626] hover:bg-rose-700 text-white font-bold cursor-pointer"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. Security Audit Trail */}
      <section className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-3">
        <h2 className="text-base font-extrabold text-[#0F172A]">4. Security Audit Trail ({auditLogs.length})</h2>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-slate-500">No audit events recorded yet.</p>
        ) : (
          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 text-xs">
            {auditLogs.map((log) => (
              <div key={log.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono font-bold text-[#0F172A]">{log.action}</span>
                  <span className="text-slate-500"> · {log.note || log.targetId}</span>
                </div>
                <span className="text-[10px] text-slate-400 font-mono">
                  {new Date(log.createdAt).toLocaleString('en-PK')}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Edit Wallet / Return Fine Modal */}
      {editingWallet && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form
            onSubmit={handleApplyWalletAdjustment}
            className="bg-white rounded-2xl border border-[#E2E8F0] max-w-md w-full p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold text-[#F85606] uppercase">Manage Reseller Wallet</div>
                <h3 className="text-base font-extrabold text-[#0F172A]">
                  {editingWallet.walletCode || editingWallet.userId.slice(0, 10)} · {editingWallet.accountHolderName || editingWallet.accountTitle}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Available: {formatPkr(editingWallet.availableBalancePkr)} · Pending: {formatPkr(editingWallet.pendingBalancePkr)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingWallet(null)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Action Type</label>
              <select
                value={adjustMode}
                onChange={(e) => setAdjustMode(e.target.value as typeof adjustMode)}
                className="w-full h-10 px-3 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold"
              >
                <option value="return_fine">Deduct Return Fine (Order Return)</option>
                <option value="credit_available">Credit / Add to Available Balance</option>
                <option value="set_available">Set Available Balance Exactly</option>
                <option value="set_pending">Set Pending Profit Balance Exactly</option>
              </select>
            </div>

            {adjustMode === 'return_fine' && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Returned Order # (optional)</label>
                <input
                  value={adjustOrderRef}
                  onChange={(e) => setAdjustOrderRef(e.target.value)}
                  placeholder="e.g. KJF-R-20261224-AB12CD"
                  className="w-full h-9 px-3 rounded-lg border border-[#E2E8F0] text-xs font-mono"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Amount (PKR) *</label>
              <input
                required
                type="number"
                min={adjustMode === 'set_available' || adjustMode === 'set_pending' ? 0 : 1}
                step={1}
                value={adjustAmount}
                onChange={(e) => setAdjustAmount(e.target.value)}
                placeholder="e.g. 250"
                className="w-full h-10 px-3 rounded-lg border border-[#E2E8F0] text-sm font-mono font-bold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Reason / Ledger Note *</label>
              <input
                required
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder={adjustMode === 'return_fine' ? 'Courier return charges for refused parcel' : 'Reason for balance update'}
                className="w-full h-10 px-3 rounded-lg border border-[#E2E8F0] text-xs"
              />
            </div>

            {adjustMode === 'return_fine' && (
              <div className="rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-[11px] text-amber-900 flex items-start gap-2">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5" />
                <span>If the fine exceeds available balance, the remaining shortfall is recorded as Outstanding Fine Due.</span>
              </div>
            )}

            <button
              type="submit"
              disabled={adjustBusy}
              className={`w-full h-10 rounded-xl text-white text-xs font-extrabold cursor-pointer disabled:opacity-50 ${
                adjustMode === 'return_fine' ? 'bg-[#DC2626] hover:bg-rose-700' : 'bg-[#0F172A] hover:bg-slate-800'
              }`}
            >
              {adjustBusy ? 'Saving...' : adjustMode === 'return_fine' ? 'Apply Return Fine' : 'Save Balance Update'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
