const generateBankReference = () => {
  return `REF-${Date.now()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
};
module.exports = generateBankReference;