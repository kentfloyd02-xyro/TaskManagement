const express = require('express');
const router = express.Router();
const multer = require('multer');
const { protect } = require('../middleware/auth');
const ReviewMaterial = require('../models/ReviewMaterial');
const { extractTextFromFile } = require('../utils/fileParser');
const {
  checkAndIncrementAiUsage,
  generateReviewQuestions,
} = require('../services/geminiService');
const { emitUserDataChange } = require('../utils/socketSync');

// Configure multer memory storage for fast file parsing
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB max
});

/**
 * @route   GET /api/reviewer/materials
 * @desc    Get user saved quiz and exam review materials
 * @access  Private
 */
router.get('/materials', protect, async (req, res) => {
  try {
    const { category } = req.query;
    const filter = { user: req.user._id };
    if (category && (category === 'quiz' || category === 'exam')) {
      filter.category = category;
    }

    const materials = await ReviewMaterial.find(filter).sort({ createdAt: -1 });
    res.json({
      success: true,
      count: materials.length,
      data: materials,
    });
  } catch (err) {
    console.error('[Get Review Materials Error]', err);
    res.status(500).json({ success: false, message: 'Failed to fetch review materials' });
  }
});

/**
 * @route   GET /api/reviewer/materials/:id
 * @desc    Get specific review material with questions
 * @access  Private
 */
router.get('/materials/:id', protect, async (req, res) => {
  try {
    const material = await ReviewMaterial.findOne({
      _id: req.params.id,
      user: req.user._id,
    });

    if (!material) {
      return res.status(404).json({ success: false, message: 'Review material not found' });
    }

    res.json({ success: true, data: material });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error retrieving material' });
  }
});

/**
 * @route   POST /api/reviewer/generate
 * @desc    Upload file & generate Quiz or Exam using Gemini AI
 * @access  Private
 */
router.post('/generate', protect, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Please upload a document file (.pdf, .docx, .pptx, or .txt)' });
    }

    const {
      subject,
      category = 'quiz', // 'quiz' or 'exam'
      questionCount = 10, // 10, 25, 50
      hasTimer = false,
      timerDurationSeconds = 0,
      questionTypePreference = 'multiple_choice', // multiple_choice, identification, enumeration, mixed
      title,
    } = req.body;

    if (!subject || subject.trim() === '') {
      return res.status(400).json({ success: false, message: 'Subject name is required.' });
    }

    // Check Token Limit for Regular User
    const usageCheck = await checkAndIncrementAiUsage(req.user._id);
    if (!usageCheck.allowed) {
      return res.status(429).json({
        success: false,
        message: usageCheck.message,
        usage: usageCheck,
      });
    }

    // 1. Extract text from uploaded document
    const extractedText = await extractTextFromFile(req.file);
    if (!extractedText || extractedText.trim().length < 20) {
      return res.status(400).json({
        success: false,
        message: 'Could not extract enough readable text from the uploaded file. Please ensure the document is not empty or image-only.',
      });
    }

    // 2. Generate questions via Gemini 3.8 Flash
    const countNumber = parseInt(questionCount, 10) || 10;
    const generatedQuestions = await generateReviewQuestions({
      subject,
      category,
      questionCount: countNumber,
      questionType: questionTypePreference,
      textContext: extractedText,
    });

    const finalTitle = title || `${subject} ${category.toUpperCase()}`;

    // Prevent duplicates: Check if material with same title & category already exists for user
    let existingMaterial = await ReviewMaterial.findOne({
      user: req.user._id,
      title: finalTitle,
      category,
    });

    if (existingMaterial) {
      existingMaterial.questions = generatedQuestions;
      existingMaterial.questionCount = generatedQuestions.length;
      existingMaterial.sourceFileName = req.file.originalname;
      existingMaterial.hasTimer = hasTimer === 'true' || hasTimer === true;
      existingMaterial.timerDurationSeconds = parseInt(timerDurationSeconds, 10) || 0;
      existingMaterial.questionTypePreference = questionTypePreference;
      await existingMaterial.save();

      emitUserDataChange(req, 'reviewers', 'update', existingMaterial);
      return res.status(200).json({
        success: true,
        message: `Successfully refreshed existing ${category.toUpperCase()}!`,
        data: existingMaterial,
        usage: usageCheck,
        deduplicated: true,
      });
    }

    // 3. Save to MongoDB
    const newMaterial = await ReviewMaterial.create({
      user: req.user._id,
      title: finalTitle,
      subject,
      category,
      questionTypePreference,
      hasTimer: hasTimer === 'true' || hasTimer === true,
      timerDurationSeconds: parseInt(timerDurationSeconds, 10) || 0,
      questionCount: generatedQuestions.length,
      questions: generatedQuestions,
      sourceFileName: req.file.originalname,
    });

    emitUserDataChange(req, 'reviewers', 'create', newMaterial);
    res.status(201).json({
      success: true,
      message: `Successfully generated ${generatedQuestions.length} questions for ${category.toUpperCase()}!`,
      data: newMaterial,
      usage: usageCheck,
    });
  } catch (err) {
    console.error('[Reviewer Generate Error]', err);
    let errorMsg = err.message || 'Error processing file and generating questions.';
    try {
      const parsed = JSON.parse(errorMsg);
      if (parsed.error?.message) {
        errorMsg = parsed.error.message;
      }
    } catch (_) {}

    if (errorMsg.includes('503') || errorMsg.includes('high demand') || errorMsg.includes('UNAVAILABLE')) {
      errorMsg = 'Kasalukuyang mataas ang server traffic ni Google AI (Spike in demand). Paki-click lang muli ang Generate.';
    }

    res.status(err.status || 500).json({
      success: false,
      message: errorMsg,
    });
  }
});

/**
 * @route   GET /api/reviewer/history
 * @desc    Get all completed quiz & exam attempt history for the student (newest first)
 * @access  Private
 */
router.get('/history', protect, async (req, res) => {
  try {
    const materials = await ReviewMaterial.find({
      user: req.user._id,
      'attemptHistory.0': { $exists: true },
    })
      .select('title subject category questionTypePreference questionCount attemptHistory')
      .lean();

    const historyItems = [];
    for (const mat of materials) {
      for (const att of mat.attemptHistory || []) {
        historyItems.push({
          _id: att._id,
          materialId: mat._id,
          title: mat.title,
          subject: mat.subject,
          category: mat.category,
          questionTypePreference: mat.questionTypePreference,
          score: att.score,
          totalQuestions: att.totalQuestions,
          percentage: att.percentage,
          takenAt: att.takenAt,
          answers: att.answers || [],
        });
      }
    }

    historyItems.sort((a, b) => new Date(b.takenAt) - new Date(a.takenAt));

    res.json({
      success: true,
      count: historyItems.length,
      data: historyItems,
    });
  } catch (err) {
    console.error('[Reviewer History Error]', err);
    res.status(500).json({ success: false, message: 'Failed to load exam history' });
  }
});

/**
 * @route   PUT /api/reviewer/materials/:id/score
 * @desc    Record completion score & full answer snapshot into attemptHistory
 * @access  Private
 */
router.put('/materials/:id/score', protect, async (req, res) => {
  try {
    const { score, totalQuestions, answers } = req.body;
    const material = await ReviewMaterial.findOne({
      _id: req.params.id,
      user: req.user._id,
    });

    if (!material) {
      return res.status(404).json({ success: false, message: 'Review material not found' });
    }

    const total = Number(totalQuestions) || material.questions?.length || material.questionCount || 1;
    const numericScore = Number(score) || 0;
    const percentage = Math.round((numericScore / Math.max(1, total)) * 100);

    material.lastScore = numericScore;
    material.lastTakenAt = new Date();

    if (Array.isArray(answers) && answers.length > 0) {
      if (!Array.isArray(material.attemptHistory)) {
        material.attemptHistory = [];
      }
      material.attemptHistory.unshift({
        score: numericScore,
        totalQuestions: total,
        percentage,
        takenAt: new Date(),
        answers,
      });
      // Keep latest 20 attempts per reviewer
      if (material.attemptHistory.length > 20) {
        material.attemptHistory = material.attemptHistory.slice(0, 20);
      }
    }

    await material.save();
    emitUserDataChange(req, 'reviewers', 'update', material);

    res.json({ success: true, data: material });
  } catch (err) {
    console.error('[Score Save Error]', err);
    res.status(500).json({ success: false, message: 'Error updating score and history' });
  }
});

/**
 * @route   DELETE /api/reviewer/materials/:id/history/:attemptId
 * @desc    Delete a specific attempt from history
 * @access  Private
 */
router.delete('/materials/:id/history/:attemptId', protect, async (req, res) => {
  try {
    const material = await ReviewMaterial.findOne({
      _id: req.params.id,
      user: req.user._id,
    });

    if (!material) {
      return res.status(404).json({ success: false, message: 'Review material not found' });
    }

    material.attemptHistory = (material.attemptHistory || []).filter(
      (a) => String(a._id) !== String(req.params.attemptId)
    );
    await material.save();

    res.json({ success: true, message: 'History record deleted' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error deleting history record' });
  }
});

/**
 * @route   DELETE /api/reviewer/materials/:id
 * @desc    Delete a saved quiz or exam
 * @access  Private
 */
router.delete('/materials/:id', protect, async (req, res) => {
  try {
    const material = await ReviewMaterial.findOneAndDelete({
      _id: req.params.id,
      user: req.user._id,
    });

    if (!material) {
      return res.status(404).json({ success: false, message: 'Review material not found' });
    }

    emitUserDataChange(req, 'reviewers', 'delete', { _id: req.params.id });
    res.json({ success: true, message: 'Review material deleted successfully' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error deleting material' });
  }
});

module.exports = router;
