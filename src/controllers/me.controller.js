const getMe = (req, res) => {
  res.status(200).json({ user: req.user });
};

module.exports = { getMe };
