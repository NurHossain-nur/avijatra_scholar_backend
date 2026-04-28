const express = require('express');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const cors = require('cors');
const http = require('http'); // Required for WebSockets
const { Server } = require('socket.io'); // Import Socket.io
const { GoogleGenerativeAI } = require("@google/generative-ai");
const Groq = require("groq-sdk"); // Import Groq
const fs = require('fs');
const path = require('path');

// Load env variables
dotenv.config();

// Route files
const authRoutes = require('./routes/authRoutes');
const lectureRoutes = require('./routes/lectureRoutes');

const app = express();

// 1. Create HTTP server from Express app
const server = http.createServer(app);

// 2. Initialize Socket.io and allow CORS from your React frontend
const io = new Server(server, {
  cors: {
    origin: "*", // In production, replace with your frontend URL
    methods: ["GET", "POST"]
  }
});

// Middleware
app.use(express.json()); // Allows us to accept JSON data in req.body
app.use(cors()); // Enables cross-origin requests from the React frontend

// Mount routers
app.use('/api/auth', authRoutes);
app.use('/api/lectures', lectureRoutes);
// Initialize Gemini
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    
// Initialize Groq
const groq = new Groq({
    apiKey: process.env.GROQ_API_KEY
});

// Connect to MongoDB
mongoose.connect(process.env.MONGO_URI)
    .then(() => console.log('✅ MongoDB Connected Successfully'))
    .catch((err) => console.log('❌ MongoDB Connection Error:', err.message));


const processCompleteAudioFile = async (socketId, audioBlob) => {
    console.log(`\n🎙️ Processing new 30-second chunk...`);

    io.to(socketId).emit('ai-transcription-update', {
        type: 'note',
        content: '\n\n*[Transcribing audio...]*\n\n'
    });

    try {
        // --- BRAIN 1: GROQ (Audio to Text) ---
        // Groq requires a physical file, so we temporarily save the blob
        const tempFilePath = path.join(__dirname, `temp_${socketId}_${Date.now()}.webm`);
        fs.writeFileSync(tempFilePath, Buffer.from(audioBlob));

        let transcription;
        try {
            transcription = await groq.audio.transcriptions.create({
                file: fs.createReadStream(tempFilePath),
                model: "whisper-large-v3",
                prompt: "The subject might be Physics, Computer Science, or Engineering.",
                response_format: "json",
            });
        } finally {
            // FINALLY ALWAYS runs, guaranteeing the file is deleted even on API crashes
            if (fs.existsSync(tempFilePath)) {
                fs.unlinkSync(tempFilePath);
            }
        }

        const rawText = transcription.text.trim();
        console.log(`📝 Groq Heard: "${rawText}"`);

        // --- THE HALLUCINATION FILTER ---
        // Catch Whisper's famous silent-audio hallucinations
        const whisperHallucinations = [
            "thank you.", "thank you", 
            "thanks for watching.", "thanks for watching",
            "please subscribe.", "subscribe.", "amen."
        ];

        const isHallucination = whisperHallucinations.includes(rawText.toLowerCase());

        // If it's silent, too short, or a known hallucination, stop the pipeline!
        if (!rawText || rawText.length < 10 || isHallucination) {
            console.log("🤫 Silence or AI Hallucination detected. Waiting for real speech...");
            return; 
        }

        io.to(socketId).emit('ai-transcription-update', {
            type: 'note',
            content: '\n\n*[Formatting notes...]*\n\n'
        });

        // --- MEMORY MANAGEMENT ---
        const session = activeSessions[socketId];
        const userLanguage = session?.language || 'English';
        
        // Keep only the last 3 chunks (1.5 minutes) of context to save tokens
        if (session.recentContext.length > 4) {
            session.recentContext.shift(); 
        }
        const pastContextString = session.recentContext.join(" ");
        
        // Add the current text to memory for the NEXT round
        session.recentContext.push(rawText);

        // --- BRAIN 2: GROQ LLM (The Autonomous Scholar) ---
        const chatCompletion = await groq.chat.completions.create({
            messages: [
                {
                    role: "system",
                    content: "You are an elite, autonomous AI University Professor. You process live lecture transcripts, filter out noise, and generate deep, textbook-quality study guides. You MUST strictly output valid JSON."
                },
                {
                    role: "user",
                    content: `
                    Analyze this new lecture chunk. 

                    **CORE RULES:**
                    1. **The A-to-Z Expansion:** If a NEW academic topic is introduced, do not just summarize. Generate a deep, comprehensive A-to-Z explanation of the concept, supplementing the teacher's words with your own expert knowledge. If it's a CONTINUING topic from the past context, dive deeper into the specific sub-topic being discussed.
                    2. **Signal-to-Noise Filter:** Mercilessly ignore student chatter, discipline issues, silence, or jokes. If the chunk contains NO academic value, return an empty markdown string.
                    3. **Language Translation:** The output MUST be in ${userLanguage}. If the user selected 'Both (English & Bangla)', write the technical explanation in English, followed immediately by a clear Bangla translation block.
                    4. **Action Items:** Extract any verbal homework, assignments, or exam dates mentioned.

                    **Past Context:** "${pastContextString}"
                    **New Transcript:** "${rawText}"
                    
                    Return STRICTLY as a JSON object with this exact structure:
                    {
                        "markdownNote": "The comprehensive, highly formatted textbook markdown...",
                        "keywords": [
                            { "term": "Academic Term", "definition": "University-level definition" }
                        ],
                        "actionItems": ["Any homework or exam dates mentioned, or empty array"]
                    }`
                }
            ],
            model: "llama-3.3-70b-versatile",
            response_format: { type: "json_object" },
        });

        const cleanJson = chatCompletion.choices[0].message.content;
        const parsedData = JSON.parse(cleanJson);

        console.log("✅ Groq Notes formatted successfully!");

        // Only send updates if the AI determined there was actual academic value
        if (parsedData.markdownNote.trim().length > 0) {
            io.to(socketId).emit('ai-transcription-update', {
                type: 'note',
                content: parsedData.markdownNote
            });
            // ... (emit keywords and actionItems similarly)
        }

        if (parsedData.keywords && parsedData.keywords.length > 0) {
            parsedData.keywords.forEach(kw => {
                io.to(socketId).emit('ai-transcription-update', {
                    type: 'keyword',
                    content: kw
                });
            });
        }

    } catch (error) {
        console.error("❌ Pipeline Error:", error.message);
        io.to(socketId).emit('ai-transcription-update', {
            type: 'note',
            content: `\n\n**[System Note]:** Processing interrupted.\n\n`
        });
    }
};

const activeSessions = {};

io.on('connection', (socket) => {
    console.log(`📡 Device connected: ${socket.id}`);

    socket.on('start-session', (data) => {
        activeSessions[socket.id] = { language: data.language || 'English', recentContext: [] };
    });

    socket.on('audio-file-chunk', (audioBlob) => {
        processCompleteAudioFile(socket.id, audioBlob);
    });

    socket.on('disconnect', () => console.log(`🔌 Disconnected: ${socket.id}`));
});

// Basic route to check if server is alive
app.get('/', (req, res) => {
    res.send('Live AI Classroom API is running...');
});

const PORT = process.env.PORT || 5000;

server.listen(PORT, () => {
    console.log(`🚀 Server running on port ${PORT}`);
});