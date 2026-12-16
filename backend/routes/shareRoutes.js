const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { protect } = require('../middleware/auth');
const SharePackage = require('../models/SharePackage');
const User = require('../models/User');
const ReviewMaterial = require('../models/ReviewMaterial');
const ClassSchedule = require('../models/ClassSchedule');
const Subject = require('../models/Subject');
const Task = require('../models/Task');
const { emitUserDataChange } = require('../utils/socketSync');

// Generate clean 6-character uppercase share code (excluding confusing chars 0, O, I, 1)
async function generateUniqueShareCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 10; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) {
      code += chars[bytes[i] % chars.length];
    }
    const exists = await SharePackage.findOne({ code }).lean();
    if (!exists) return code;
  }
  return crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 6);
}

/**
 * @route   POST /api/share/create
 * @desc    Create a shareable package (code + optional direct send to friends/emails)
 * @access  Private
 */
router.post('/create', protect, async (req, res) => {
  try {
    const { type, itemIds = [], recipientIds = [], recipientEmails = [], note = '' } = req.body;

    if (!['reviewer', 'schedule', 'subject', 'task'].includes(type)) {
      return res.status(400).json({ success: false, message: 'Invalid share type.' });
    }

    let payload = null;
    let title = '';
    let itemCount = 0;

    // 1. Build self-contained snapshot payload based on type
    if (type === 'reviewer') {
      const query = { user: req.user._id };
      if (Array.isArray(itemIds) && itemIds.length > 0) {
        query._id = { $in: itemIds };
      }
      const mats = await ReviewMaterial.find(query).lean();
      if (!mats.length) {
        return res.status(404).json({ success: false, message: 'Walang nakitang quiz o exam reviewer na mase-share.' });
      }
      payload = mats.map((m) => ({
        title: m.title,
        subject: m.subject,
        category: m.category || 'quiz',
        questionTypePreference: m.questionTypePreference || 'multiple_choice',
        hasTimer: Boolean(m.hasTimer),
        timerDurationSeconds: m.timerDurationSeconds || 0,
        questionCount: m.questions?.length || m.questionCount || 0,
        sourceFileName: m.sourceFileName || '',
        questions: (m.questions || []).map((q) => ({
          q: q.q,
          type: q.type || 'multiple_choice',
          a: q.a || [],
          c: q.c ?? 0,
          expectedAnswer: q.expectedAnswer || '',
          expectedItems: q.expectedItems || [],
          explanation: q.explanation || '',
        })),
      }));
      itemCount = payload.length;
      title =
        payload.length === 1
          ? `${payload[0].subject} — ${payload[0].title} (${payload[0].questionCount} Qs)`
          : `${payload.length} Quiz & Exam Reviewers`;
    } else if (type === 'schedule') {
      const query = { user: req.user._id };
      if (Array.isArray(itemIds) && itemIds.length > 0) {
        query._id = { $in: itemIds };
      }
      const scheds = await ClassSchedule.find(query).lean();
      if (!scheds.length) {
        return res.status(404).json({ success: false, message: 'Walang nakitang class schedule na mase-share.' });
      }
      payload = scheds.map((s) => ({
        subjectCode: s.subjectCode,
        subjectName: s.subjectName,
        instructor: s.instructor || '',
        room: s.room || '',
        days: s.days || [],
        startTime: s.startTime,
        endTime: s.endTime,
        color: s.color || '#2563eb',
        reminderMinutesBefore: s.reminderMinutesBefore || 15,
        isReminderActive: s.isReminderActive !== false,
      }));
      itemCount = payload.length;
      title =
        payload.length === 1
          ? `${payload[0].subjectCode} — ${payload[0].subjectName}`
          : `Weekly Class Timetable (${payload.length} Classes)`;
    } else if (type === 'subject') {
      const query = { user: req.user._id, isArchived: { $ne: true } };
      if (Array.isArray(itemIds) && itemIds.length > 0) {
        query._id = { $in: itemIds };
      }
      const subs = await Subject.find(query).lean();
      if (!subs.length) {
        return res.status(404).json({ success: false, message: 'Walang nakitang subjects na mase-share.' });
      }
      payload = subs.map((s) => ({
        code: s.code,
        name: s.name,
        color: s.color || '#3b82f6',
        instructor: s.instructor || '',
        schedule: s.schedule || '',
        room: s.room || '',
      }));
      itemCount = payload.length;
      title =
        payload.length === 1
          ? `${payload[0].code} — ${payload[0].name}`
          : `Subjects List (${payload.length} Subjects)`;
    } else if (type === 'task') {
      const query = { user: req.user._id, isArchived: { $ne: true } };
      if (Array.isArray(itemIds) && itemIds.length > 0) {
        query._id = { $in: itemIds };
      }
      const tasks = await Task.find(query).lean();
      if (!tasks.length) {
        return res.status(404).json({ success: false, message: 'Walang nakitang tasks na mase-share.' });
      }
      payload = tasks.map((t) => ({
        title: t.title,
        description: t.description || '',
        taskType: t.taskType || 'Assignment',
        academicPeriod: t.academicPeriod || 'Prelim',
        priority: t.priority || 'Medium',
        status: 'To Do',
        deadline: t.deadline || null,
        estimatedMinutes: t.estimatedMinutes || 60,
        checklist: (t.checklist || []).map((c) => ({ text: c.text, isCompleted: false })),
      }));
      itemCount = payload.length;
      title =
        payload.length === 1
          ? payload[0].title
          : `Tasks & Assignments (${payload.length} Items)`;
    }

    // 2. Resolve direct recipients (by userId or email)
    const recipientUserIdSet = new Set();
    if (Array.isArray(recipientIds)) {
      recipientIds.forEach((id) => {
        if (id && String(id) !== String(req.user._id)) {
          recipientUserIdSet.add(String(id));
        }
      });
    }
    if (Array.isArray(recipientEmails) && recipientEmails.length > 0) {
      const cleanEmails = recipientEmails
        .map((e) => (e || '').trim().toLowerCase())
        .filter(Boolean);
      if (cleanEmails.length > 0) {
        const matchedUsers = await User.find({ email: { $in: cleanEmails } }).select('_id');
        matchedUsers.forEach((u) => {
          if (String(u._id) !== String(req.user._id)) {
            recipientUserIdSet.add(String(u._id));
          }
        });
      }
    }

    const recipients = Array.from(recipientUserIdSet).map((uid) => ({
      user: uid,
      status: 'pending',
      receivedAt: new Date(),
    }));

    const code = await generateUniqueShareCode();
    const sharePkg = await SharePackage.create({
      code,
      sender: req.user._id,
      type,
      title,
      note: (note || '').trim().slice(0, 200),
      itemCount,
      payload,
      recipients,
    });

    // 3. Real-time Socket.IO notification to direct recipients
    const io = req.app.get('io');
    if (io && recipients.length > 0) {
      recipients.forEach((r) => {
        io.to(`user_${r.user.toString()}`).emit('share_received', {
          code,
          type,
          title,
          senderName: req.user.name,
        });
      });
    }

    res.status(201).json({
      success: true,
      data: {
        _id: sharePkg._id,
        code: sharePkg.code,
        type: sharePkg.type,
        title: sharePkg.title,
        note: sharePkg.note,
        itemCount: sharePkg.itemCount,
        recipientsCount: recipients.length,
        createdAt: sharePkg.createdAt,
      },
    });
  } catch (err) {
    console.error('[Share Create Error]:', err);
    res.status(500).json({ success: false, message: err.message || 'Failed to create share package.' });
  }
});

/**
 * @route   GET /api/share/code/:code
 * @desc    Preview a shared package by its 6-character code before importing
 * @access  Private
 */
router.get('/code/:code', protect, async (req, res) => {
  try {
    const cleanCode = (req.params.code || '').trim().toUpperCase();
    const pkg = await SharePackage.findOne({ code: cleanCode })
      .populate('sender', 'name email course yearLevel avatar')
      .lean();

    if (!pkg) {
      return res.status(404).json({
        success: false,
        message: `Walang nakitang shared data para sa code na "${cleanCode}". I-double check ang code.`,
      });
    }

    res.json({
      success: true,
      data: {
        _id: pkg._id,
        code: pkg.code,
        type: pkg.type,
        title: pkg.title,
        note: pkg.note,
        itemCount: pkg.itemCount,
        importCount: pkg.importCount,
        sender: pkg.sender,
        createdAt: pkg.createdAt,
        previewItems: Array.isArray(pkg.payload)
          ? pkg.payload.slice(0, 8).map((item) => ({
              label:
                item.title ||
                (item.subjectCode ? `${item.subjectCode} - ${item.subjectName}` : null) ||
                (item.code ? `${item.code} - ${item.name}` : 'Item'),
              sub:
                item.subject ||
                (item.days ? `${item.days.join(', ')} • ${item.startTime}-${item.endTime}` : null) ||
                item.instructor ||
                item.academicPeriod ||
                '',
            }))
          : [],
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to look up share code.' });
  }
});

/**
 * @route   POST /api/share/import/:code
 * @desc    Clone a shared package into the logged-in user's own account (with deduplication)
 * @access  Private
 */
router.post('/import/:code', protect, async (req, res) => {
  try {
    const cleanCode = (req.params.code || '').trim().toUpperCase();
    const pkg = await SharePackage.findOne({ code: cleanCode });

    if (!pkg) {
      return res.status(404).json({
        success: false,
        message: `Walang nakitang shared data para sa code na "${cleanCode}".`,
      });
    }

    const userId = req.user._id;
    const items = Array.isArray(pkg.payload) ? pkg.payload : [];
    let importedCount = 0;

    if (pkg.type === 'reviewer') {
      for (const m of items) {
        const existing = await ReviewMaterial.findOne({
          user: userId,
          title: m.title,
          category: m.category || 'quiz',
        });
        if (existing) {
          existing.questions = m.questions;
          existing.questionCount = m.questions?.length || m.questionCount || 0;
          existing.subject = m.subject;
          existing.questionTypePreference = m.questionTypePreference;
          existing.hasTimer = m.hasTimer;
          existing.timerDurationSeconds = m.timerDurationSeconds;
          await existing.save();
        } else {
          await ReviewMaterial.create({
            user: userId,
            title: m.title,
            subject: m.subject,
            category: m.category || 'quiz',
            questionTypePreference: m.questionTypePreference || 'multiple_choice',
            hasTimer: Boolean(m.hasTimer),
            timerDurationSeconds: m.timerDurationSeconds || 0,
            questionCount: m.questions?.length || m.questionCount || 0,
            questions: m.questions || [],
            sourceFileName: m.sourceFileName || `Shared (${pkg.code})`,
          });
        }
        importedCount++;
      }
      emitUserDataChange(req, 'reviewers', 'batch');
    } else if (pkg.type === 'schedule') {
      for (const s of items) {
        const existing = await ClassSchedule.findOne({
          user: userId,
          subjectCode: s.subjectCode,
          startTime: s.startTime,
        });
        if (existing) {
          existing.subjectName = s.subjectName;
          existing.instructor = s.instructor;
          existing.room = s.room;
          existing.days = s.days;
          existing.endTime = s.endTime;
          existing.color = s.color;
          await existing.save();
        } else {
          await ClassSchedule.create({
            user: userId,
            ...s,
          });
        }
        importedCount++;
      }
      emitUserDataChange(req, 'schedules', 'batch');
    } else if (pkg.type === 'subject') {
      for (const s of items) {
        const existing = await Subject.findOne({
          user: userId,
          code: { $regex: new RegExp(`^${(s.code || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
          isArchived: false,
        });
        if (existing) {
          existing.name = s.name;
          existing.color = s.color;
          existing.instructor = s.instructor;
          existing.schedule = s.schedule;
          existing.room = s.room;
          await existing.save();
        } else {
          await Subject.create({
            user: userId,
            ...s,
          });
        }
        importedCount++;
      }
      emitUserDataChange(req, 'subjects', 'batch');
    } else if (pkg.type === 'task') {
      for (const t of items) {
        const existing = await Task.findOne({
          user: userId,
          title: { $regex: new RegExp(`^${(t.title || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
          academicPeriod: t.academicPeriod || 'Prelim',
          isArchived: false,
        });
        if (!existing) {
          await Task.create({
            user: userId,
            ...t,
          });
        }
        importedCount++;
      }
      emitUserDataChange(req, 'tasks', 'batch');
    }

    // Update recipient status if user was a direct recipient
    const recipEntry = (pkg.recipients || []).find((r) => String(r.user) === String(userId));
    if (recipEntry) {
      recipEntry.status = 'accepted';
      recipEntry.acceptedAt = new Date();
    }
    pkg.importCount = (pkg.importCount || 0) + 1;
    await pkg.save();

    res.json({
      success: true,
      message: `Matagumpay na na-import ang ${importedCount} item(s) mula sa "${pkg.title}"!`,
      type: pkg.type,
      importedCount,
    });
  } catch (err) {
    console.error('[Share Import Error]:', err);
    res.status(500).json({ success: false, message: err.message || 'Failed to import shared data.' });
  }
});

/**
 * @route   GET /api/share/inbox
 * @desc    Get incoming direct shares and user's own sent share codes
 * @access  Private
 */
router.get('/inbox', protect, async (req, res) => {
  try {
    const userId = req.user._id;

    const [incomingRaw, sentRaw] = await Promise.all([
      SharePackage.find({
        recipients: { $elemMatch: { user: userId, status: { $ne: 'declined' } } },
      })
        .populate('sender', 'name email course yearLevel avatar')
        .sort({ createdAt: -1 })
        .limit(40)
        .lean(),
      SharePackage.find({ sender: userId })
        .populate('recipients.user', 'name email avatar')
        .sort({ createdAt: -1 })
        .limit(40)
        .lean(),
    ]);

    const incoming = incomingRaw.map((pkg) => {
      const myRecip = (pkg.recipients || []).find((r) => String(r.user) === String(userId));
      return {
        _id: pkg._id,
        code: pkg.code,
        type: pkg.type,
        title: pkg.title,
        note: pkg.note,
        itemCount: pkg.itemCount,
        sender: pkg.sender,
        status: myRecip?.status || 'pending',
        receivedAt: myRecip?.receivedAt || pkg.createdAt,
        acceptedAt: myRecip?.acceptedAt || null,
      };
    });

    const sent = sentRaw.map((pkg) => ({
      _id: pkg._id,
      code: pkg.code,
      type: pkg.type,
      title: pkg.title,
      note: pkg.note,
      itemCount: pkg.itemCount,
      importCount: pkg.importCount || 0,
      recipients: (pkg.recipients || []).map((r) => ({
        user: r.user,
        status: r.status,
      })),
      createdAt: pkg.createdAt,
    }));

    res.json({
      success: true,
      incoming,
      sent,
    });
  } catch (err) {
    console.error('[Share Inbox Error]:', err);
    res.status(500).json({ success: false, message: 'Failed to load Share Hub.' });
  }
});

/**
 * @route   POST /api/share/decline/:id
 * @desc    Decline / dismiss an incoming direct share
 * @access  Private
 */
router.post('/decline/:id', protect, async (req, res) => {
  try {
    const pkg = await SharePackage.findById(req.params.id);
    if (!pkg) {
      return res.status(404).json({ success: false, message: 'Share package not found.' });
    }
    const recipEntry = (pkg.recipients || []).find((r) => String(r.user) === String(req.user._id));
    if (recipEntry) {
      recipEntry.status = 'declined';
      await pkg.save();
    }
    res.json({ success: true, message: 'Share declined.' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to decline share.' });
  }
});

/**
 * @route   DELETE /api/share/:id
 * @desc    Delete / revoke a share code created by the user
 * @access  Private
 */
router.delete('/:id', protect, async (req, res) => {
  try {
    const pkg = await SharePackage.findOneAndDelete({
      _id: req.params.id,
      sender: req.user._id,
    });
    if (!pkg) {
      return res.status(404).json({ success: false, message: 'Share package not found.' });
    }
    res.json({ success: true, message: 'Share code deleted.' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to delete share code.' });
  }
});

module.exports = router;
