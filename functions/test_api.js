const https = require('https');
const fs = require('fs');

const envContent = fs.readFileSync('functions/.env', 'utf8');
const apiKey = envContent.match(/GEMINI_API_KEY=(.+)/)[1].trim();

const modelsToTest = ['gemini-flash-latest', 'gemini-2.5-flash', 'gemini-2.0-flash-lite'];

async function testModel(model) {
  return new Promise((resolve) => {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
    const req = https.request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (json.candidates) {
            console.log(`[SUCCESS] ${model} works! Answer:`, json.candidates[0].content.parts[0].text.trim());
          } else {
            console.log(`[FAILED] ${model} - Error:`, json.error?.message || data);
          }
        } catch (e) {
          console.log(`[FAILED] ${model} - Raw:`, data);
        }
        resolve();
      });
    });
    req.write(JSON.stringify({
      contents: [{ parts: [{ text: "Hello, reply with 'OK'" }] }]
    }));
    req.end();
  });
}

async function runAll() {
  for (const m of modelsToTest) {
    await testModel(m);
  }
}

runAll();
