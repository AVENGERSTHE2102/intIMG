import React, { useState, useRef, useEffect } from 'react';
import { UploadCloud, X, Sun, Zap, CloudSun, Moon, ImageIcon, Search, Sparkles, Wand2, CheckCircle2 } from 'lucide-react';
import prompts from './prompts.json';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const uploadToTmpFiles = async (base64Str) => {
  try {
    const res = await fetch(base64Str);
    const blob = await res.blob();
    const formData = new FormData();
    formData.append('file', blob, 'image.jpg');
    const uploadRes = await fetch('https://tmpfiles.org/api/v1/upload', { method: 'POST', body: formData });
    if (!uploadRes.ok) throw new Error('Upload failed');
    const data = await uploadRes.json();
    return data.data.url.replace('tmpfiles.org/', 'tmpfiles.org/dl/');
  } catch (e) {
    console.warn('Temp upload failed:', e);
    return null;
  }
};

const analyzeImage = async (imageBase64, geminiApiKey) => {
  const base64Data = imageBase64.split(',')[1];
  const mimeType = imageBase64.split(';')[0].split(':')[1];
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiApiKey}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{
        parts: [
          {
            text: `Analyze this real estate property image and respond in JSON only, no markdown. Return an object with these keys:
- "roomType": string (e.g. "Living Room", "Bedroom", "Kitchen")
- "issues": array of short strings describing problems (e.g. "Poor lighting", "Clutter on floor", "Clothes visible", "Dark corners")
- "potential": short 1-sentence description of the room's selling potential after enhancement` },
          { inlineData: { mimeType, data: base64Data } }
        ]
      }]
    })
  });
  if (!res.ok) return null;
  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  try {
    return JSON.parse(text.replace(/```json|```/g, '').trim());
  } catch {
    return null;
  }
};

const enhancePrompt = async (basePromptText, geminiApiKey) => {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiApiKey}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{
        parts: [{
          text: `You are an expert real estate AI prompt engineer. 
Take the following user request and expand it into a highly detailed text-to-image prompt. 
CRITICAL RULES:
1. The exact structural geometry of the room MUST NOT CHANGE. Walls, windows, and core shape must remain identical.
2. DO NOT REMOVE EXISTING FURNITURE. The room should look furnished and lived-in but neat.
3. Remove ONLY mess, clutter, stray clothes, debris, and personal items.
4. Focus on lighting, camera angle, and photorealism suitable for a premium listing.

Return ONLY the enhanced prompt string, nothing else.

User Request: "${basePromptText}"`
        }]
      }]
    })
  });
  if (!res.ok) return basePromptText;
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || basePromptText;
};

const generateWithKie = async (enhancedPrompt, imageUrlForKie, kieApiKey) => {
  const createRes = await fetch('https://api.kie.ai/api/v1/jobs/createTask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${kieApiKey}` },
    body: JSON.stringify({
      model: 'nano-banana-pro',
      input: {
        prompt: enhancedPrompt,
        aspect_ratio: '1:1',
        resolution: '1K',
        output_format: 'png',
        ...(imageUrlForKie ? { image_input: [imageUrlForKie] } : {})
      }
    })
  });
  const taskData = await createRes.json();
  if (taskData.code !== 200 || !taskData.data?.taskId) {
    throw new Error(`Task creation failed: ${taskData.msg || 'Unknown API error'}`);
  }
  const taskId = taskData.data.taskId;
  for (let i = 0; i < 20; i++) {
    await new Promise(r => setTimeout(r, 4000));
    const pollRes = await fetch(`https://api.kie.ai/api/v1/jobs/recordInfo?taskId=${taskId}`, {
      headers: { 'Authorization': `Bearer ${kieApiKey}` }
    });
    const pollData = await pollRes.json();
    if (pollData.data?.state === 'success') {
      const results = JSON.parse(pollData.data.resultJson);
      return results.resultUrls[0];
    } else if (pollData.data?.state === 'fail') {
      throw new Error(`Generation failed: ${pollData.data.failMsg}`);
    }
  }
  throw new Error('Generation timed out. Please try again.');
};

// ─── Icon Maps ────────────────────────────────────────────────────────────────

const iconMap = {
  Sun: <Sun className="option-icon" size={24} />,
  Zap: <Zap className="option-icon" size={24} />,
  CloudSun: <CloudSun className="option-icon" size={24} />,
  Moon: <Moon className="option-icon" size={24} />,
  Home: <ImageIcon className="option-icon" size={24} />,
  Coffee: <ImageIcon className="option-icon" size={24} />,
  Sparkles: <Sparkles className="option-icon" size={24} />,
};

// ─── Pipeline Steps ───────────────────────────────────────────────────────────

const STEPS = [
  { id: 'upload', icon: <UploadCloud size={18} />, label: 'Uploading Image' },
  { id: 'analyze', icon: <Search size={18} />, label: 'Analyzing Room' },
  { id: 'enhance', icon: <Wand2 size={18} />, label: 'Enhancing Prompt' },
  { id: 'generate', icon: <Sparkles size={18} />, label: 'Generating Image' },
];

// ─── App ──────────────────────────────────────────────────────────────────────

function App() {
  const [image, setImage] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [roomAnalysis, setRoomAnalysis] = useState(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  const [selectedCondition, setSelectedCondition] = useState(null);
  const [customPrompt, setCustomPrompt] = useState('');

  const [isGenerating, setIsGenerating] = useState(false);
  const [currentStep, setCurrentStep] = useState(null); // 'upload' | 'analyze' | 'enhance' | 'generate'
  const [completedSteps, setCompletedSteps] = useState([]);
  const [resultImage, setResultImage] = useState(null);

  const fileInputRef = useRef(null);
  const geminiApiKey = import.meta.env.VITE_GEMINI_API_KEY;
  const kieApiKey = import.meta.env.VITE_KIE_API_KEY;

  const processNewImage = async (base64) => {
    setImage(base64);
    setPreviewUrl(base64);
    setResultImage(null);
    setRoomAnalysis(null);
    setIsAnalyzing(true);
    try {
      if (geminiApiKey) {
        const analysis = await analyzeImage(base64, geminiApiKey);
        setRoomAnalysis(analysis);
      }
    } catch (e) {
      console.warn('Analysis failed silently:', e);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleImageUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) { alert('Please upload a valid image file.'); return; }
    const reader = new FileReader();
    reader.onloadend = () => processNewImage(reader.result);
    reader.readAsDataURL(file);
  };

  const handleDragOver = (e) => { e.preventDefault(); e.currentTarget.classList.add('drag-active'); };
  const handleDragLeave = (e) => { e.preventDefault(); e.currentTarget.classList.remove('drag-active'); };
  const handleDrop = (e) => {
    e.preventDefault();
    e.currentTarget.classList.remove('drag-active');
    const file = e.dataTransfer.files[0];
    if (file && file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onloadend = () => processNewImage(reader.result);
      reader.readAsDataURL(file);
    }
  };

  const clearImage = (e) => {
    e.stopPropagation();
    setImage(null); setPreviewUrl(null); setResultImage(null); setRoomAnalysis(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const markDone = (stepId, setter) => {
    setter(prev => [...prev, stepId]);
  };

  const handleGenerate = async () => {
    let basePrompt = '';
    if (customPrompt.trim()) {
      basePrompt = selectedCondition ? `${customPrompt}. Apply this style: ${selectedCondition.prompt}` : customPrompt;
    } else if (selectedCondition) {
      basePrompt = selectedCondition.prompt;
    }
    if (!basePrompt) { alert('Please provide a custom prompt or select a style.'); return; }

    if (!kieApiKey || !geminiApiKey) {
      alert('API Keys missing. Set VITE_KIE_API_KEY and VITE_GEMINI_API_KEY in your .env file.');
      return;
    }

    setIsGenerating(true);
    setResultImage(null);
    setCompletedSteps([]);
    setCurrentStep('upload');

    try {
      // STEP 0: Upload image
      const imageUrl = image ? await uploadToTmpFiles(image) : null;
      setCompletedSteps(['upload']); setCurrentStep('analyze');

      // STEP 1: Analyze (already done passively, but we show it here as a step for UX)
      await new Promise(r => setTimeout(r, 600)); // brief pause so user sees "Analyzing"
      setCompletedSteps(p => [...p, 'analyze']); setCurrentStep('enhance');

      // STEP 2: Enhance prompt
      const enhanced = await enhancePrompt(basePrompt, geminiApiKey);
      console.log('Gemini Enhanced Prompt:', enhanced);
      setCompletedSteps(p => [...p, 'enhance']); setCurrentStep('generate');

      // STEP 3: Generate
      const url = await generateWithKie(enhanced, imageUrl, kieApiKey);
      setCompletedSteps(p => [...p, 'generate']);
      setResultImage(url);
    } catch (err) {
      console.error('Workflow error:', err);
      alert(`Enhancement failed:\n\n${err.message}`);
    } finally {
      setIsGenerating(false);
      setCurrentStep(null);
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
          {/* ── Upload ──────────────────────────────────────── */}
          <section>
            <h2>1. Upload Property Photo</h2>
            <div className="card">
              {!previewUrl ? (
                <div className="upload-area" onClick={() => fileInputRef.current?.click()}
                  onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}>
                  <UploadCloud className="upload-icon" size={48} />
                  <h3>Click or drag image to upload</h3>
                  <p style={{ marginTop: '0.5rem', fontSize: '0.875rem' }}>PNG, JPG up to 10MB</p>
                </div>
              ) : (
                <div className="uploaded-image-container">
                  <img src={previewUrl} alt="Uploaded Interior" className="uploaded-image" />
                  <button className="clear-btn" onClick={clearImage} title="Remove image"><X size={20} /></button>
                </div>
              )}
              <input type="file" ref={fileInputRef} onChange={handleImageUpload} accept="image/*" style={{ display: 'none' }} />
            </div>

            {/* ── Room Analysis Card ──────────────────────── */}
            {isAnalyzing && (
              <div className="analysis-card analyzing">
                <div className="analysis-spinner" />
                <span>Analyzing room…</span>
              </div>
            )}
            {!isAnalyzing && roomAnalysis && (
              <div className="analysis-card">
                <div className="analysis-header">
                  <Search size={16} />
                  <strong>{roomAnalysis.roomType || 'Room'} Detected</strong>
                </div>
                {roomAnalysis.issues?.length > 0 && (
                  <div className="analysis-issues">
                    {roomAnalysis.issues.map((issue, i) => (
                      <span key={i} className="issue-tag">{issue}</span>
                    ))}
                  </div>
                )}
                {roomAnalysis.potential && (
                  <p className="analysis-potential">✨ {roomAnalysis.potential}</p>
                )}
              </div>
            )}
          </section>

          {/* ── Prompt + Style ──────────────────────────────── */}
          <section>
            <h2>2. Describe &amp; Select Enhancement</h2>
            <div style={{ marginBottom: '1.5rem' }}>
              <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 500 }}>Custom Prompt (optional)</label>
              <textarea
                value={customPrompt}
                onChange={(e) => setCustomPrompt(e.target.value)}
                placeholder="e.g. Bright modern living room with natural light and no clutter…"
                style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)', minHeight: '90px', resize: 'vertical', fontFamily: 'inherit', fontSize: '0.95rem' }}
              />
            </div>

            <div className="options-grid">
              {prompts.map((condition) => (
                <div key={condition.id}
                  className={`option-card ${selectedCondition?.id === condition.id ? 'selected' : ''}`}
                  onClick={() => setSelectedCondition(prev => prev?.id === condition.id ? null : condition)}>
                  {iconMap[condition.icon] || <ImageIcon className="option-icon" size={24} />}
                  <div className="option-name">{condition.name}</div>
                  <div className="option-desc">{condition.description}</div>
                </div>
              ))}
            </div>

            <div className="action-section">
              <button className="btn btn-primary" onClick={handleGenerate}
                disabled={(!customPrompt && !selectedCondition) || isGenerating || isAnalyzing}
                style={{ width: '100%', padding: '1rem', fontSize: '1rem' }}>
                {isGenerating ? 'Enhancing…' : 'Enhance Property Image'}
              </button>
            </div>
          </section>
        </div>

        {/* ── Pipeline Progress ────────────────────────────── */}
        {isGenerating && (
          <section className="result-section">
            <h2>Enhancement in Progress</h2>
            <div className="pipeline">
              {STEPS.map((step) => {
                const isDone = completedSteps.includes(step.id);
                const isActive = currentStep === step.id;
                return (
                  <div key={step.id} className={`pipeline-step ${isDone ? 'done' : ''} ${isActive ? 'active' : ''}`}>
                    <div className="pipeline-icon">
                      {isDone ? <CheckCircle2 size={20} /> : isActive ? <div className="step-spinner" /> : step.icon}
                    </div>
                    <span className="pipeline-label">{step.label}</span>
                    {isActive && <span className="pipeline-dots"><span /><span /><span /></span>}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* ── Result ──────────────────────────────────────── */}
        {!isGenerating && resultImage && (
          <section className="result-section">
            <h2>Enhanced Property</h2>
            <div className="result-image-wrapper">
              <img src={resultImage} alt="AI Enhanced Property" className="result-image" />
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

export default App;
