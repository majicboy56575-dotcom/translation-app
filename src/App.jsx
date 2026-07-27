import React from 'react';
import { Routes, Route } from 'react-router-dom';
import CameraScreen from './screens/CameraScreen';
import ResultScreen from './screens/ResultScreen';

function App() {
  return (
    <Routes>
      <Route path="/" element={<CameraScreen />} />
      <Route path="/camera" element={<CameraScreen />} />
      <Route path="/result" element={<ResultScreen />} />
    </Routes>
  );
}

export default App;
