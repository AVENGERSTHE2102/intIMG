import React, { useState, useRef } from 'react';
import { UploadCloud, X, Sun, Zap, CloudSun, Moon, ImageIcon } from 'lucide-react';
import prompts from './prompts.json';

// API Call processing
const uploadToTmpFiles = async (base64Str) => {
  try {
    const res = await fetch(base64Str);
    const blob = await res.blob();
    const formData = new FormData();
    formData.append('file', blob, 'image.jpg');

    const uploadRes = await fetch('https://tmpfiles.org/api/v1/upload', {
      method: 'POST',
      body: formData
    });

    if (!uploadRes.ok) throw new Error("Failed to upload temporarily.");
    const data = await uploadRes.json();
    return data.data.url.replace('tmpfiles.org/', 'tmpfiles.org/dl/');
  } catch (error) {
    console.warn("Temporary image upload failed:", error);
    return null; // Fallback to prompt-only if upload fails
  }
};

const callAIWorkflow = async (imageBase64, basePromptText) => {
  const kieApiKey = import.meta.env.VITE_KIE_API_KEY;
  const geminiApiKey = import.meta.env.VITE_GEMINI_API_KEY;

  if (!kieApiKey || !geminiApiKey) {
    throw new Error('API Keys missing. Please set VITE_KIE_API_KEY and VITE_GEMINI_API_KEY in your .env file.');
  }

  try {
    // -------------------------------------------------------------
    // STEP 0: Upload Image to Public URL (Kie AI Requirement)
    // -------------------------------------------------------------
    let imageUrlForKie = null;
    if (imageBase64) {
      imageUrlForKie = await uploadToTmpFiles(imageBase64);
      console.log("Temporary Image URL generated for Kie AI:", imageUrlForKie);
    }

    // -------------------------------------------------------------
    // STEP 1: Use Gemini 2.5 Flash as a Prompt Enhancer
    // -------------------------------------------------------------
    let enhancedPrompt = basePromptText;

    const flashUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiApiKey}`;
    const flashResponse = await fetch(flashUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [{
            text: `You are an expert real estate AI prompt engineer. 
Take the following user request and expand it into a highly detailed text-to-image prompt. 
CRITICAL RULES:
1. Emphasize that the exact structural geometry of the room MUST NOT CHANGE. The walls, windows, and core shape must remain identical.
2. DO NOT REMOVE EXISTING FURNITURE unless specifically asked to. The room should look furnished and lived-in but neat.
3. Explicitly instruct the AI to remove ONLY mess, clutter, stray clothes, debris, and personal items. 
4. Focus on lighting, camera angle, and photorealism suitable for a premium listing.

Return ONLY the enhanced prompt string, nothing else.

User Request: "${basePromptText}"`
          }]
        }]
      })
    });

    if (flashResponse.ok) {
      const flashData = await flashResponse.json();
      const aiText = flashData.candidates?.[0]?.content?.parts?.[0]?.text;
      if (aiText) {
        enhancedPrompt = aiText.trim();
        console.log("Gemini Enhanced Prompt:", enhancedPrompt);
      }
    }

    // -------------------------------------------------------------
    // STEP 2: Call Kie AI Nano Banana Pro with the enhanced prompt
    // -------------------------------------------------------------
    const createTaskResponse = await fetch("https://api.kie.ai/api/v1/jobs/createTask", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${kieApiKey}`
      },
      body: JSON.stringify({
        model: "nano-banana-pro",
        input: {
          prompt: enhancedPrompt,
          aspect_ratio: "1:1",
          resolution: "1K",
          output_format: "png",
          ...(imageUrlForKie ? { image_input: [imageUrlForKie] } : {})
        }
      })
    });

    const taskData = await createTaskResponse.json();

    if (taskData.code === 200 && taskData.data?.taskId) {
      const taskId = taskData.data.taskId;

      // Polling loop
      let attempts = 0;
      while (attempts < 20) {
        await new Promise(r => setTimeout(r, 4000)); // wait 4s
        attempts++;

        const pollResponse = await fetch(`https://api.kie.ai/api/v1/jobs/recordInfo?taskId=${taskId}`, {
          method: "GET",
          headers: {
            "Authorization": `Bearer ${kieApiKey}`
          }
        });
        const pollData = await pollResponse.json();

        if (pollData.data?.state === 'success') {
          const results = JSON.parse(pollData.data.resultJson);
          const generatedImageUrl = results.resultUrls[0];
          return { success: true, generatedImageUrl };
        } else if (pollData.data?.state === 'fail') {
          throw new Error(`Generation failed: ${pollData.data.failMsg}`);
        }
        // else state is 'waiting', 'queuing', or 'generating', so we loop
      }

      throw new Error('Generation timed out. Please try again.');
    } else {
      throw new Error(`Task creation failed: ${taskData.msg || 'Unknown API error'}`);
    }

  } catch (error) {
    console.error('API Error:', error);
    throw error;
  }
};

const iconMap = {
  Sun: <Sun className="option-icon" size={24} />,
  Zap: <Zap className="option-icon" size={24} />,
  CloudSun: <CloudSun className="option-icon" size={24} />,
  Moon: <Moon className="option-icon" size={24} />
};

function App() {
  const [image, setImage] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [selectedCondition, setSelectedCondition] = useState(null);
  const [customPrompt, setCustomPrompt] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [resultImage, setResultImage] = useState(null);

  const fileInputRef = useRef(null);

  const handleImageUpload = (e) => {
    const file = e.target.files[0];
    if (file) {
      if (file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onloadend = () => {
          setImage(reader.result);
          setPreviewUrl(reader.result);
          setResultImage(null); // Reset previous results
        };
        reader.readAsDataURL(file);
      } else {
        alert('Please upload a valid image file.');
      }
    }
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.currentTarget.classList.add('drag-active');
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.currentTarget.classList.remove('drag-active');
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.currentTarget.classList.remove('drag-active');
    const file = e.dataTransfer.files[0];
    if (file && file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setImage(reader.result);
        setPreviewUrl(reader.result);
        setResultImage(null);
      };
      reader.readAsDataURL(file);
    }
  };

  const clearImage = (e) => {
    e.stopPropagation();
    setImage(null);
    setPreviewUrl(null);
    setResultImage(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleGenerate = async () => {
    // Determine the prompt to use
    let finalPrompt = '';
    if (customPrompt.trim()) {
      if (selectedCondition) finalPrompt = `${customPrompt}. Apply this lighting style: ${selectedCondition.prompt}`;
      else finalPrompt = customPrompt;
    } else if (selectedCondition) {
      finalPrompt = selectedCondition.prompt;
    }

    if (!finalPrompt) {
      alert("Please provide a custom prompt or select a lighting style.");
      return;
    }

    setIsGenerating(true);
    setResultImage(null);

    try {
      const response = await callAIWorkflow(image, finalPrompt);
      if (response.success) {
        setResultImage(response.generatedImageUrl);
      }
    } catch (error) {
      console.error('API Error:', error);
      alert(`Simulation failed:\n\n${error.message}`);
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="app-container">
      <header className="app-header">
        <h1>Real Estate Image Enhancer</h1>
        <p>Enhance property images using AI lighting correction, virtual staging, and decluttering to maximize listing engagement.</p>
      </header>

      <main>
        <div className="main-content">
          {/* Upload Section */}
          <section>
            <h2>1. Upload Property Photo</h2>
            <div className="card">
              {!previewUrl ? (
                <div
                  className="upload-area"
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                >
                  <UploadCloud className="upload-icon" size={48} />
                  <h3>Click or drag image to upload</h3>
                  <p style={{ marginTop: '0.5rem', fontSize: '0.875rem' }}>PNG, JPG up to 10MB</p>
                </div>
              ) : (
                <div className="uploaded-image-container">
                  <img src={previewUrl} alt="Uploaded Interior" className="uploaded-image" />
                  <button className="clear-btn" onClick={clearImage} title="Remove image">
                    <X size={20} />
                  </button>
                </div>
              )}
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleImageUpload}
                accept="image/*"
                style={{ display: 'none' }}
              />
            </div>
          </section>

          {/* Configuration Section */}
          <section>
            <h2>2. Describe & Select Lighting Style</h2>
            <div style={{ marginBottom: '1.5rem' }}>
              <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 500 }}>Custom Prompt (Optional if style selected)</label>
              <textarea
                value={customPrompt}
                onChange={(e) => setCustomPrompt(e.target.value)}
                placeholder="Describe your desired interior generation or lighting details..."
                style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)', minHeight: '100px', resize: 'vertical', fontFamily: 'inherit' }}
              />
            </div>

            <div className="options-grid">
              {prompts.map((condition) => (
                <div
                  key={condition.id}
                  className={`option-card ${selectedCondition?.id === condition.id ? 'selected' : ''}`}
                  onClick={() => setSelectedCondition(condition)}
                >
                  {iconMap[condition.icon] || <ImageIcon className="option-icon" size={24} />}
                  <div className="option-name">{condition.name}</div>
                  <div className="option-desc">{condition.description}</div>
                </div>
              ))}
            </div>

            <div className="action-section">
              <button
                className="btn btn-primary"
                onClick={handleGenerate}
                disabled={(!customPrompt && !selectedCondition) || isGenerating}
                style={{ width: '100%', padding: '1rem', fontSize: '1rem' }}
              >
                {isGenerating ? 'Simulating...' : 'Simulate Lighting'}
              </button>
            </div>
          </section>
        </div>

        {/* Results Section */}
        {(isGenerating || resultImage) && (
          <section className="result-section">
            <h2>Resulting Ambiance</h2>
            <div className="result-image-wrapper">
              {isGenerating ? (
                <div className="loader">
                  <div className="spinner"></div>
                  <p>Applying {selectedCondition.name} lighting...</p>
                </div>
              ) : (
                <img src={resultImage} alt="Generated Result" className="result-image" />
              )}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

export default App;
