const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const crypto = require('crypto');

const userSchema = new mongoose.Schema({
    name: {
        type: String,
        required: [true, 'Please provide a name']
    },
    email: {
        type: String,
        required: [true, 'Please provide an email'],
        unique: true,
        match: [
            /^\w+([\.-]?\w+)*@\w+([\.-]?\w+)*(\.\w{2,3})+$/,
            'Please provide a valid email'
        ]
    },
    password: {
        type: String,
        required: [true, 'Please provide a password'],
        minlength: 6,
        select: false // Ensures password isn't returned in general database queries
    },
    isVerified: {
        type: Boolean,
        default: false
    },
    emailVerificationToken: String,
    emailVerificationExpire: Date,
    // --- NEW: Password Reset Fields ---
    resetPasswordToken: String,
    resetPasswordExpire: Date
    // ----------------------------------
}, { timestamps: true });

// Pre-save hook: Hash the password before saving it to MongoDB
// MODERN WAY
userSchema.pre('save', async function() {
    // 1. Notice we removed 'next' from the function parameters
    
    if (!this.isModified('password')) {
        return; // 2. We just use 'return' to stop the function!
    }
    
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
});

// Method: Compare incoming password with the hashed password
userSchema.methods.matchPassword = async function(enteredPassword) {
    return await bcrypt.compare(enteredPassword, this.password);
};

// --- NEW: Method to generate and hash the password reset token ---
userSchema.methods.getResetPasswordToken = function () {
    // 1. Generate a raw 20-character hexadecimal token
    const resetToken = crypto.randomBytes(20).toString('hex');

    // 2. Hash the raw token and save it to the database field we created above
    this.resetPasswordToken = crypto
        .createHash('sha256')
        .update(resetToken)
        .digest('hex');

    // 3. Set the expiration time to 10 minutes from exactly right now
    this.resetPasswordExpire = Date.now() + 10 * 60 * 1000;

    // 4. Return the RAW token so your authController can email it to the user
    return resetToken;
};
// -----------------------------------------------------------------

// --- NEW: Method to generate email verification token ---
userSchema.methods.getVerificationToken = function () {
    const verificationToken = crypto.randomBytes(20).toString('hex');

    this.emailVerificationToken = crypto
        .createHash('sha256')
        .update(verificationToken)
        .digest('hex');

    // Token expires in 24 hours
    this.emailVerificationExpire = Date.now() + 24 * 60 * 60 * 1000;

    return verificationToken;
};

module.exports = mongoose.model('User', userSchema);