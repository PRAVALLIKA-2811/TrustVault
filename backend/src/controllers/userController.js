import { User } from '../models/User.js';
import { escapeRegex } from '../utils/sanitize.js';

/**
 * Searches registered users by email fragment so document owners can select recipients
 * without exposing sensitive user directory metadata (only id, name, email returned).
 */
export async function searchUsersByEmail(req, res, next) {
  try {
    const query = typeof req.query.email === 'string' ? req.query.email.trim() : '';
    if (query.length < 3) {
      return res.status(400).json({ error: 'Search query must be at least 3 characters.' });
    }
    if (query.length > 100) {
      return res.status(400).json({ error: 'Search query is too long.' });
    }

    const safePattern = new RegExp(escapeRegex(query), 'i');
    const users = await User.find({
      email: safePattern,
      _id: { $ne: req.user._id }
    })
      .select('_id name email')
      .limit(10)
      .lean();

    return res.status(200).json({ users });
  } catch (err) {
    return next(err);
  }
}
