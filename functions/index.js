const { onRequest } = require("firebase-functions/v2/https");
const cors = require("cors")({ origin: true });
const admin = require("firebase-admin");
const { GoogleAuth } = require("google-auth-library");

admin.initializeApp();

const auth = new GoogleAuth({
  scopes: ["https://www.googleapis.com/auth/cloud-platform"]
});

function buildTranslationPrompt(sourceLang, targetLang) {
  return `You are an OCR and translation assistant. Analyze this image and:
1. Detect all visible text in the image.
2. Identify the language of the text (it should be ${sourceLang}).
3. Translate all detected text from ${sourceLang} to ${targetLang}.
4. Estimate the approximate position of each text block in the image as percentage values (top, left, width).

Return ONLY a valid JSON object in the following format, with no extra text or markdown:
{
  "detectedLanguage": "detected language name",
  "blocks": [
    {
      "original": "original text",
      "translated": "translated text",
      "position": { "top": 20, "left": 10, "width": 40 }
    }
  ],
  "fullOriginal": "all original text combined",
  "fullTranslated": "all translated text combined"
}

If no text is found in the image, return:
{ "detectedLanguage": "none", "blocks": [], "fullOriginal": "", "fullTranslated": "" }`;
}

exports.translateImage = onRequest({ cors: true, maxInstances: 10 }, async (req, res) => {
  return cors(req, res, async () => {
    try {
      if (req.method !== "POST") {
        return res.status(405).send("Method Not Allowed");
      }

      const { imageDataUrl, sourceLang, targetLang } = req.body;

      if (!imageDataUrl || !sourceLang || !targetLang) {
        return res.status(400).send({ error: "Missing required fields" });
      }

      // Extract base64 data and mime type from data URL
      const match = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s);
      if (!match) {
        return res.status(400).send({ error: "Invalid image data format." });
      }
      const mimeType = match[1];
      const base64Data = match[2];

      const requestPayload = {
        contents: [{
          parts: [
            { text: buildTranslationPrompt(sourceLang, targetLang) },
            { inlineData: { mimeType, data: base64Data } }
          ]
        }],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 2048,
          responseMimeType: "application/json",
        }
      };

      let response;

      // 1. Primary Attempt: Use Vertex AI with Google Cloud Service Account OAuth Token
      // This uses st-app-8eb83's Blaze plan directly and requires NO API KEYS!
      try {
        const client = await auth.getClient();
        const tokenResponse = await client.getAccessToken();
        const token = tokenResponse.token;
        const projectId = process.env.GCP_PROJECT || process.env.GCLOUD_PROJECT || 'st-app-8eb83';

        const vertexEndpoint = `https://us-central1-aiplatform.googleapis.com/v1/projects/${projectId}/locations/us-central1/publishers/google/models/gemini-1.5-flash-001:generateContent`;

        response = await fetch(vertexEndpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify(requestPayload)
        });
      } catch (authError) {
        console.error("Vertex AI OAuth attempt failed:", authError.message, authError.stack);
      }

      if (response && !response.ok) {
        const errText = await response.text().catch(() => "N/A");
        console.error("Vertex AI REST API failed with status:", response.status, "Response:", errText);
      }

      // 2. Fallback Attempt: Call Generative Language API with API Key if available
      const apiKey = process.env.GEMINI_API_KEY;
      if ((!response || !response.ok) && apiKey) {
        const geminiEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`;
        response = await fetch(geminiEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestPayload)
        });
      }

      if (!response || !response.ok) {
        const errorData = response ? await response.json().catch(() => ({})) : {};
        console.error("Gemini API Error:", errorData);
        const errorMsg = errorData?.error?.message || `API Error: ${response?.status || 500}`;
        return res.status(500).send({ error: errorMsg });
      }

      const data = await response.json();
      const textContent = data?.candidates?.[0]?.content?.parts?.[0]?.text;

      if (!textContent) {
        return res.status(500).send({ error: "No response from Gemini API" });
      }

      // Parse JSON from response
      let parsedResult;
      try {
        parsedResult = JSON.parse(textContent.trim());
      } catch (e1) {
        try {
          let cleaned = textContent
            .replace(/```(?:json|JSON)?\s*/g, '')
            .replace(/```\s*/g, '')
            .trim();

          if (!cleaned.startsWith('{') && !cleaned.startsWith('[')) {
            const jsonMatch = cleaned.match(/[\{\[][\s\S]*[\}\]]/);
            if (jsonMatch) {
              cleaned = jsonMatch[0];
            }
          }

          parsedResult = JSON.parse(cleaned);
        } catch (e2) {
          console.error("Failed to parse Gemini response:", textContent);
          return res.status(500).send({ error: "Failed to parse Gemini response as JSON", raw: textContent });
        }
      }

      return res.status(200).send(parsedResult);
    } catch (error) {
      console.error("Error in translateImage:", error);
      return res.status(500).send({ error: "Internal Server Error" });
    }
  });
});
