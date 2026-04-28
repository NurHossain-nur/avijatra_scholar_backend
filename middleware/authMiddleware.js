const jwt = require('jsonwebtoken');
const User = require('../models/User');

exports.protect = async (req, res, next) => {
    let token;

    // 1. Check if the frontend sent an Authorization header containing a "Bearer" token
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
        try {
            // 2. Extract the token from the string (Format is "Bearer abc123token...")
            token = req.headers.authorization.split(' ')[1];

            // 3. Verify the token using your secret key
            const decoded = jwt.verify(token, process.env.JWT_SECRET);

            // 4. Find the user in the database using the ID hidden inside the token
            // We use .select('-password') so we don't accidentally pass the hashed password around
            req.user = await User.findById(decoded.id).select('-password');

            // 5. If everything is good, let them pass to the route!
            next();
        } catch (error) {
            console.error("Auth Middleware Error:", error.message);
            return res.status(401).json({ success: false, message: 'Not authorized, token failed or expired' });
        }
    }

    // 6. If no token was found at all, kick them out
    if (!token) {
        return res.status(401).json({ success: false, message: 'Not authorized, no token provided' });
    }
};