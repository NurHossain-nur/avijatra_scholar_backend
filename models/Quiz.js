// --- ADD THIS EXACTLY AT LINE 1 ---
const mongoose = require('mongoose');
// ----------------------------------

const QuizSchema = new mongoose.Schema({
    noteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Note', required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    mcqs: [{
        question: String,
        options: [String],
        correctAnswer: String,
        explanation: String
    }],
    shortQuestions: [{
        type: { type: String, enum: ['Gyan', 'Anudhabon'] },
        question: String,
        suggestedAnswer: String
    }]
}, { timestamps: true });

module.exports = mongoose.model('Quiz', QuizSchema);