const User = require('../models/User');
const jwt = require('jsonwebtoken');

const crypto = require('crypto');
const nodemailer = require('nodemailer');

// Helper function to generate a JWT token
const generateToken = (id) => {
    return jwt.sign({ id }, process.env.JWT_SECRET, {
        expiresIn: '30d',
    });
};

// @desc    Register a new user (UPDATED TO SINGLE-SAVE)
// @route   POST /api/auth/register
exports.registerUser = async (req, res) => {
    try {
        const { name, email, password } = req.body;

        const userExists = await User.findOne({ email });
        if (userExists) {
            return res.status(400).json({ success: false, message: 'User already exists' });
        }

        // 1. Just CREATE the object in memory (Do not save to DB yet)
        const user = new User({ name, email, password });

        // 2. Generate the token and attach it to the object
        const verificationToken = user.getVerificationToken();
        
        // 3. NOW save everything to the database AT ONCE
        await user.save();

        const verifyUrl = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/verify-email/${verificationToken}`;

        const message = `Welcome to AvijatraScholar!\n\nPlease click the link below to verify your email address and activate your account:\n\n${verifyUrl}`;

        try {
            await sendEmail({
                email: user.email,
                subject: 'Verify your AvijatraScholar Account',
                message,
            });

            res.status(201).json({ 
                success: true, 
                message: 'Registration successful! Please check your email to verify your account.' 
            });
        } catch (err) {
            console.error(err);
            user.emailVerificationToken = undefined;
            user.emailVerificationExpire = undefined;
            await user.save({ validateBeforeSave: false });

            return res.status(500).json({ success: false, message: 'Email could not be sent' });
        }
    } catch (error) {
        console.error("Registration Error: ", error);
        res.status(500).json({ success: false, message: error.message });
    }
};

// @desc    Verify Email (NEW)
// @route   GET /api/auth/verifyemail/:token
exports.verifyEmail = async (req, res) => {
    try {
        // Hash token from URL
        const emailVerificationToken = crypto
            .createHash('sha256')
            .update(req.params.token)
            .digest('hex');

        // Find user by token and ensure it hasn't expired
        const user = await User.findOne({
            emailVerificationToken,
            emailVerificationExpire: { $gt: Date.now() },
        });

        if (!user) {
            return res.status(400).json({ success: false, message: 'Invalid or expired verification token' });
        }

        // Mark as verified and clear tokens
        user.isVerified = true;
        user.emailVerificationToken = undefined;
        user.emailVerificationExpire = undefined;
        await user.save({ validateBeforeSave: false });

        res.status(200).json({ success: true, message: 'Email verified successfully. You can now log in.' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// @desc    Login user (UPDATED TO CHECK VERIFICATION)
// @route   POST /api/auth/login
exports.loginUser = async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({ success: false, message: 'Please provide email and password' });
        }

        const user = await User.findOne({ email }).select('+password');
        if (!user) {
            return res.status(401).json({ success: false, message: 'Invalid credentials' });
        }

        const isMatch = await user.matchPassword(password);
        if (!isMatch) {
            return res.status(401).json({ success: false, message: 'Invalid credentials' });
        }

        // --- NEW: Block login if not verified ---
        if (!user.isVerified) {
            return res.status(401).json({ success: false, message: 'Please check your email and verify your account before logging in.' });
        }
        // ----------------------------------------

        res.status(200).json({
            success: true,
            user: { id: user._id, name: user.name, email: user.email },
            token: generateToken(user._id)
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};


// Helper function to send email (You should eventually move this to a separate utils file)
const sendEmail = async (options) => {
    const transporter = nodemailer.createTransport({
        // For production, use SendGrid, Mailgun, or AWS SES. 
        // For testing, you can use a Gmail account with an "App Password".
        service: 'Gmail', 
        auth: {
            user: process.env.EMAIL_USER, // e.g., youravijatrascholar@gmail.com
            pass: process.env.EMAIL_PASS, // Your App Password
        },
    });

    const mailOptions = {
        from: 'AvijatraScholar Security <security@avijatra.live>',
        to: options.email,
        subject: options.subject,
        text: options.message,
    };

    await transporter.sendMail(mailOptions);
};

// @desc    Forgot Password
// @route   POST /api/auth/forgotpassword
exports.forgotPassword = async (req, res) => {
    try {
        const user = await User.findOne({ email: req.body.email });
        if (!user) {
            return res.status(404).json({ success: false, message: 'There is no user with that email' });
        }

        // Get reset token (this also saves the hashed token to the user object)
        const resetToken = user.getResetPasswordToken();
        await user.save({ validateBeforeSave: false });

        // Create reset URL (This must point to your REACT FRONTEND)
        const resetUrl = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/reset-password/${resetToken}`;

        const message = `You are receiving this email because you (or someone else) requested a password reset for AvijatraScholar.\n\nPlease click on the link below to reset your password:\n\n${resetUrl}\n\nIf you did not request this, please ignore this email.`;

        try {
            await sendEmail({
                email: user.email,
                subject: 'AvijatraScholar Password Reset Token',
                message,
            });

            res.status(200).json({ success: true, message: 'Email sent successfully' });
        } catch (err) {
            // If email fails, clear the tokens from the DB
            console.error(err);
            user.resetPasswordToken = undefined;
            user.resetPasswordExpire = undefined;
            await user.save({ validateBeforeSave: false });

            return res.status(500).json({ success: false, message: 'Email could not be sent' });
        }
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// @desc    Reset Password
// @route   PUT /api/auth/resetpassword/:token
exports.resetPassword = async (req, res) => {
    try {
        // Get hashed token from the raw token in the URL parameter
        const resetPasswordToken = crypto
            .createHash('sha256')
            .update(req.params.token)
            .digest('hex');

        // Find user by token AND check if token has not expired
        const user = await User.findOne({
            resetPasswordToken,
            resetPasswordExpire: { $gt: Date.now() },
        });

        if (!user) {
            return res.status(400).json({ success: false, message: 'Invalid or expired token' });
        }

        // Set new password
        user.password = req.body.password;
        user.resetPasswordToken = undefined;
        user.resetPasswordExpire = undefined;
        await user.save();

        // Send back a new token so they are automatically logged in
        res.status(200).json({
            success: true,
            user: { id: user._id, name: user.name, email: user.email },
            token: generateToken(user._id)
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};