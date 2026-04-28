const express = require('express');
const router = express.Router();
const Note = require('../models/Note');
const Quiz = require('../models/Quiz');
const Groq = require('groq-sdk');
const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
// Note: You will need your auth middleware here to get req.user.id

const { protect } = require('../middleware/authMiddleware');

router.post('/save-and-generate-quiz', protect, async (req, res) => {
    try {
        // 1. Extract the new fields from req.body
        const { title, language, fullMarkdown, keywords, department, level, semester } = req.body;
        // const userId = req.user.id; 
        const userId = "64f1b2c3d4e5f6a7b8c9d0e1";

        // 2. Save the final compiled Note with the new data
        const newNote = new Note({
            userId,
            title,
            language,
            department,
            level,
            semester,
            content: fullMarkdown,
            keywords
        });
        const savedNote = await newNote.save();

        // 2. Autonomously Generate the MCQ Model Test
        const quizPrompt = `
        You are an expert Bangladeshi University professor. Create a professional exam set based on the lecture notes below.
        Language: ${language}.

        1. 5 MCQs (Multiple Choice)
        2. 3 Knowledge-based (Gyan) questions (Short, factual answers).
        3. 2 Understanding-based (Anudhabon) questions (Explain a concept deeply).

        Notes: "${fullMarkdown.substring(0, 3000)}"

        Return STRICTLY as JSON:
        {
            "mcqs": [{ "question": "...", "options": ["...", "...", "...", "..."], "correctAnswer": "...", "explanation": "..." }],
            "shortQuestions": [{ "type": "Gyan/Anudhabon", "question": "...", "suggestedAnswer": "..." }]
        }
        `;

        const quizCompletion = await groq.chat.completions.create({
            messages: [{ role: "user", content: quizPrompt }],
            model: "llama-3.3-70b-versatile",
            response_format: { type: "json_object" },
        });

        const quizData = JSON.parse(quizCompletion.choices[0].message.content);

        // 3. Save the Quiz
        const newQuiz = new Quiz({
            noteId: savedNote._id,
            userId,
            mcqs: quizData.mcqs,
            shortQuestions: quizData.shortQuestions
        });
        await newQuiz.save();

        res.status(200).json({ 
            success: true, 
            message: "Lecture saved and Model Test generated!",
            noteId: savedNote._id,
            quizId: newQuiz._id
        });

    } catch (error) {
        console.error("Save/Quiz Error:", error);
        res.status(500).json({ success: false, message: "Failed to process lecture." });
    }
});


// Fetch a specific quiz by its ID
router.get('/quiz/:id', protect, async (req, res) => {
    try {
        // Find the quiz and populate the noteId so we can show the Lecture Title in the UI
        const quiz = await Quiz.findById(req.params.id).populate('noteId', 'title');

        if (!quiz) {
            return res.status(404).json({ success: false, message: "Quiz not found in database." });
        }

        res.status(200).json({ success: true, quiz });
    } catch (error) {
        console.error("Fetch Quiz Error:", error);
        res.status(500).json({ success: false, message: "Server error fetching quiz." });
    }
});
// --------------------------

// Fetch all notes for the dashboard WITH their associated Quiz IDs
router.get('/my-notes', protect, async (req, res) => {
    try {
        const userId = req.user?.id; 
        
        // Use .lean() so we can easily attach new properties to the MongoDB object
        const notes = await Note.find({ userId }).sort({ createdAt: -1 }).lean();
        
        // Find the matching quiz for every note and attach its ID
        for (let note of notes) {
            const quiz = await Quiz.findOne({ noteId: note._id }).select('_id');
            if (quiz) {
                note.quizId = quiz._id;
            }
        }
        
        res.status(200).json({ success: true, notes });
    } catch (error) {
        console.error("Fetch Notes Error:", error);
        res.status(500).json({ success: false, message: "Failed to fetch notes." });
    }
});


// Fetch a specific note by ID
router.get('/note/:id', async (req, res) => {
    try {
        const note = await Note.findById(req.params.id);
        if (!note) {
            return res.status(404).json({ success: false, message: "Note not found." });
        }
        res.status(200).json({ success: true, note });
    } catch (error) {
        console.error("Fetch Note Error:", error);
        res.status(500).json({ success: false, message: "Server error fetching note." });
    }
});

module.exports = router;