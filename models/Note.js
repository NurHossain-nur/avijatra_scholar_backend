const mongoose = require('mongoose');

const NoteSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, required: true },
    courseName: { type: String, default: 'General Lecture' },
    language: { type: String, required: true },

    // --- NEW FIELDS ---
    department: { type: String, required: true },
    level: { type: String, required: true },
    semester: { type: String, required: true },
    // ------------------
    
    content: { type: String, required: true }, // The final compiled A-to-Z Markdown
    keywords: [{
        term: String,
        definition: String
    }],
    actionItems: [String] // Homework or syllabus updates
}, { timestamps: true });

module.exports = mongoose.model('Note', NoteSchema);