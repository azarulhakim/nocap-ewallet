// Polyfill for import.meta.env used by Zustand and other libraries
// This must be imported before any library that uses import.meta.env

if (typeof global !== 'undefined') {
  // Set up process.env if it doesn't exist
  if (typeof process === 'undefined') {
    global.process = { env: {} };
  } else if (typeof process.env === 'undefined') {
    process.env = {};
  }
  
  // Set NODE_ENV to production to avoid development warnings
  if (!process.env.NODE_ENV) {
    process.env.NODE_ENV = 'production';
  }
}

// Export empty object to make this a valid module
export default {};
