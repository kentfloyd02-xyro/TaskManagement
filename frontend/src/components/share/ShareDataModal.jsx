import React, { useState, useEffect } from 'react';
import client from '../../api/client';
import {
  Share2,
  X,
  Copy,
  Check,
  Link2,
  Users,
  Mail,
  Sparkles,
  Loader2,
  AlertCircle,
  Send,
} from 'lucide-react';
import UserAvatar from '../common/UserAvatar';

const TYPE_META = {
  reviewer: { label: 'Quiz / Exam Reviewer', badge: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400' },
  schedule: { label: 'Class Schedule', badge: 'bg-blue-500/15 text-blue-600 dark:text-blue-400' },
  subject: { label: 'Subjects List', badge: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' },
  task: { label: 'Tasks & Assignments', badge: 'bg-amber-500/15 text-amber-600 dark:text-amber-400' },
};

const ShareDataModal = ({ isOpen, onClose, type = 'schedule', itemIds = [], itemLabel = '' }) => {
  const [friends, setFriends] = useState([]);
  const [selectedFriends, setSelectedFriends] = useState([]);
  const [emailInput, setEmailInput] = useState('');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [createdShare, setCreatedShare] = useState(null);
  const [copiedField, setCopiedField] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setCreatedShare(null);
    setError('');
    setSelectedFriends([]);
    setEmailInput('');
    setNote('');

    client
      .get('/friends')
      .then((res) => {
        if (res.data?.success) {
          setFriends(res.data.friends || []);
        }
      })
      .catch(() => {});
  }, [isOpen, type]);

  if (!isOpen) return null;

  const meta = TYPE_META[type] || TYPE_META.schedule;

  const toggleFriend = (id) => {
    setSelectedFriends((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleCreateShare = async (e) => {
    e.preventDefault();
    if (!navigator.onLine) {
      setError('Kailangan ng internet connection para makapag-share ng data sa ibang user.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const recipientEmails = emailInput
        .split(/[,\s]+/)
        .map((s) => s.trim())
        .filter((s) => s.includes('@'));

      const res = await client.post('/share/create', {
        type,
        itemIds,
        recipientIds: selectedFriends,
        recipientEmails,
        note,
      });

      if (res.data?.success && res.data?.data) {
        setCreatedShare(res.data.data);
      } else {
        setError(res.data?.message || 'Hindi nagawa ang share code. Pakisubukan muli.');
      }
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Error creating share link.');
    } finally {
      setLoading(false);
    }
  };

  const shareLink = createdShare
    ? `${window.location.origin}/share?code=${createdShare.code}`
    : '';

  const handleCopy = async (text, field) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField(''), 2000);
    } catch (_) {}
  };

  return (
    <div className="fixed inset-0 z-[9990] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-in fade-in duration-200">
      <div className="w-full max-w-lg glass-surface rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="p-5 sm:p-6 border-b border-slate-200/70 dark:border-slate-800/80 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-500/25">
              <Share2 className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-black text-slate-900 dark:text-white">
                  Share to Classmates
                </h2>
                <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${meta.badge}`}>
                  {meta.label}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium truncate max-w-xs">
                {itemLabel || `Share your ${meta.label.toLowerCase()} as a cloneable copy`}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
          {error && (
            <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 flex items-start gap-2.5 text-rose-700 dark:text-rose-300 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
              <span className="font-semibold">{error}</span>
            </div>
          )}

          {!createdShare ? (
            <form onSubmit={handleCreateShare} className="space-y-4">
              {/* Direct Send to Friends */}
              <div>
                <label className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                  <Users className="w-3.5 h-3.5" />
                  <span>Direct Send to Friends (Optional)</span>
                </label>

                {friends.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-36 overflow-y-auto pr-1">
                    {friends.map((f) => {
                      const active = selectedFriends.includes(f._id);
                      return (
                        <button
                          key={f._id}
                          type="button"
                          onClick={() => toggleFriend(f._id)}
                          className={`flex items-center gap-2.5 p-2.5 rounded-2xl border text-left transition-all cursor-pointer ${
                            active
                              ? 'border-blue-500 bg-blue-500/12 text-blue-700 dark:text-blue-300'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-slate-700 dark:text-slate-300 hover:border-blue-400'
                          }`}
                        >
                          <UserAvatar user={f} size="xs" />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold truncate">{f.name}</p>
                            <p className="text-[10px] opacity-70 truncate">{f.email}</p>
                          </div>
                          {active && <Check className="w-4 h-4 text-blue-500 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 bg-slate-50/70 dark:bg-slate-900/40 p-3 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800">
                    Wala ka pang friends sa Study Hub — puwede mong i-type ang email sa baba o ibigay na lang ang Share Code / Link!
                  </p>
                )}
              </div>

              {/* Direct Send by Email */}
              <div>
                <label className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                  <Mail className="w-3.5 h-3.5" />
                  <span>Send by Classmate Email (Optional)</span>
                </label>
                <input
                  type="text"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="classmate@gmail.com, friend@gmail.com"
                  className="w-full bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/80 rounded-2xl px-4 py-2.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {/* Optional Note */}
              <div>
                <label className="block text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                  Short Note (Optional)
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={160}
                  placeholder="Hal. Reviewer para sa Midterm bukas, good luck!"
                  className="w-full bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/80 rounded-2xl px-4 py-2.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="p-3 rounded-2xl bg-blue-500/8 border border-blue-500/20 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                <strong>Clone Copy:</strong> Makakagawa ang classmate mo ng sarili niyang kopya sa account niya — hindi maapektuhan ang original mong data kahit i-edit o sagutan niya ito.
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-extrabold shadow-md shadow-blue-500/25 flex items-center gap-2 disabled:opacity-50 cursor-pointer transition-all"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Generating...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-4 h-4" />
                      <span>Generate Code & Share</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          ) : (
            /* Share Created Success View */
            <div className="space-y-5 text-center animate-in fade-in duration-200">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center ring-4 ring-emerald-500/15">
                <Sparkles className="w-7 h-7" />
              </div>

              <div>
                <h3 className="text-lg font-black text-slate-900 dark:text-white">
                  Ready to Share!
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {createdShare.title}
                  {createdShare.recipientsCount > 0 &&
                    ` • Naipadala na rin sa ${createdShare.recipientsCount} classmate(s)!`}
                </p>
              </div>

              {/* 6-Character Share Code Box */}
              <div className="p-4 rounded-2xl bg-slate-100/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700/80 space-y-2">
                <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                  6-Character Share Code
                </p>
                <div className="flex items-center justify-center gap-3">
                  <span className="text-2xl sm:text-3xl font-black font-mono tracking-[0.18em] sm:tracking-[0.25em] text-teal-600 dark:text-teal-400 select-all">
                    {createdShare.code}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(createdShare.code, 'code')}
                    className="p-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white shadow-sm cursor-pointer transition-all active:scale-95"
                    title="Copy Code"
                  >
                    {copiedField === 'code' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Clickable Share Link */}
              <div className="flex items-center gap-2 p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                <Link2 className="w-4 h-4 text-slate-400 shrink-0 ml-1" />
                <input
                  type="text"
                  readOnly
                  value={shareLink}
                  className="flex-1 bg-transparent text-xs font-medium text-slate-600 dark:text-slate-300 focus:outline-none truncate"
                />
                <button
                  type="button"
                  onClick={() => handleCopy(shareLink, 'link')}
                  className="px-3 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-blue-600 hover:text-white text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer shrink-0"
                >
                  {copiedField === 'link' ? 'Copied!' : 'Copy Link'}
                </button>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="w-full py-3 rounded-2xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-extrabold cursor-pointer hover:opacity-90 transition-opacity"
              >
                Done
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ShareDataModal;
