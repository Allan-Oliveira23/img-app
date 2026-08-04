import { useState, useEffect, useRef } from 'react';

const enhanceOptions = [
  { value: 'none', label: 'Nenhum' },
  { value: 'standard', label: 'Padrão' },
  { value: 'high', label: 'Alta' }
];

function App() {
  const [activeTab, setActiveTab] = useState('converter');
  const [imageUrl, setImageUrl] = useState('');
  const [file, setFile] = useState(null);
  const [width, setWidth] = useState('');
  const [height, setHeight] = useState('');
  const [enhance, setEnhance] = useState('none');
  const [rotation, setRotation] = useState('0');
  const [resizeMode, setResizeMode] = useState('cover');
  const [outputFormat, setOutputFormat] = useState('png');
  const [previewSrc, setPreviewSrc] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [nativeDimensions, setNativeDimensions] = useState(null);
  const previewCanvasRef = useRef(null);
  const dimensionsRequestRef = useRef(0);

  const updateNativeDimensions = (source) => {
    const requestId = ++dimensionsRequestRef.current;
    if (!source) {
      setNativeDimensions(null);
      return;
    }

    const image = new Image();
    image.onload = () => {
      if (requestId !== dimensionsRequestRef.current) {
        return;
      }
      const dimensions = { width: image.naturalWidth, height: image.naturalHeight };
      setNativeDimensions(dimensions);
      setWidth(String(dimensions.width));
      setHeight(String(dimensions.height));
    };
    image.src = source;
  };

  const onFileChange = (event) => {
    const selected = event.target.files[0];
    setFile(selected);
    if (selected) {
      const reader = new FileReader();
      reader.onload = () => {
        setPreviewSrc(reader.result);
        updateNativeDimensions(reader.result);
      };
      reader.readAsDataURL(selected);
      setImageUrl('');
    } else {
      updateNativeDimensions('');
    }
  };

  const onImageUrlChange = (event) => {
    const value = event.target.value;
    setImageUrl(value);
    setFile(null);
    const source = /^https?:\/\//i.test(value) || !value ? value : `https://${value}`;
    setPreviewSrc(source);
    updateNativeDimensions(source);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setResult(null);
    setLoading(true);

    const formData = new FormData();
    if (file) {
      formData.append('image_file', file);
    } else if (imageUrl) {
      formData.append('image_url', imageUrl);
    } else {
      setError('Informe um URL ou envie um arquivo de imagem.');
      setLoading(false);
      return;
    }

    formData.append('width', width);
    formData.append('height', height);
    formData.append('rotation', rotation);
    formData.append('resize_mode', resizeMode);
    formData.append('enhance', enhance);
    formData.append('output_format', outputFormat);

    try {
      const response = await fetch('/api/convert', {
        method: 'POST',
        body: formData
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || 'Erro ao processar a imagem.');
      } else {
        setResult(data);
        setPreviewSrc(data.originalUrl || previewSrc);
        if (!nativeDimensions && data.originalWidth && data.originalHeight) {
          const dimensions = { width: data.originalWidth, height: data.originalHeight };
          setNativeDimensions(dimensions);
          setWidth(String(dimensions.width));
          setHeight(String(dimensions.height));
        }
      }
    } catch {
      setError('Não foi possível conectar à API. Tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !previewSrc) {
      return;
    }

    const img = new Image();
    img.onload = () => {
      const requestedWidth = width ? parseInt(width, 10) : null;
      const requestedHeight = height ? parseInt(height, 10) : null;
      const rotationValue = parseInt(rotation, 10) || 0;
      const canvasWidth = 520;
      const canvasHeight = 320;

      let targetWidth = requestedWidth;
      let targetHeight = requestedHeight;

      if (requestedWidth && !requestedHeight) {
        targetHeight = Math.round((img.naturalHeight / img.naturalWidth) * requestedWidth);
      }
      if (!requestedWidth && requestedHeight) {
        targetWidth = Math.round((img.naturalWidth / img.naturalHeight) * requestedHeight);
      }
      if (!targetWidth || !targetHeight) {
        targetWidth = img.naturalWidth;
        targetHeight = img.naturalHeight;
      }

      const previewScale = Math.min(
        canvasWidth / targetWidth,
        canvasHeight / targetHeight,
        1
      );

      canvas.width = canvasWidth;
      canvas.height = canvasHeight;

      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvasWidth, canvasHeight);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, canvasWidth, canvasHeight);

      const imgW = img.naturalWidth;
      const imgH = img.naturalHeight;
      const targetRenderWidth = targetWidth * previewScale;
      const targetRenderHeight = targetHeight * previewScale;
      const imgScale = resizeMode === 'cover'
        ? Math.max(targetRenderWidth / imgW, targetRenderHeight / imgH)
        : Math.min(targetRenderWidth / imgW, targetRenderHeight / imgH);
      const drawW = imgW * imgScale;
      const drawH = imgH * imgScale;
      const offsetX = (canvasWidth - drawW) / 2;
      const offsetY = (canvasHeight - drawH) / 2;

      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      if (rotationValue) {
        ctx.translate(canvasWidth / 2, canvasHeight / 2);
        ctx.rotate((rotationValue * Math.PI) / 180);
        ctx.translate(-drawW / 2, -drawH / 2);
      }

      if (resizeMode === 'contain') {
        ctx.save();
        ctx.filter = 'blur(20px)';
        ctx.globalAlpha = 0.9;
        const bgX = (canvasWidth - targetRenderWidth) / 2;
        const bgY = (canvasHeight - targetRenderHeight) / 2;
        ctx.drawImage(img, bgX, bgY, targetRenderWidth, targetRenderHeight);
        ctx.restore();
      }

      ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
      ctx.restore();
      setPreviewError('');
    };

    img.onerror = () => {
      setPreviewError('Não foi possível carregar a prévia desta imagem. Tente outro arquivo ou URL.');
    };

    img.src = previewSrc;
  }, [previewSrc, width, height, rotation, resizeMode]);

  const isEnhanceTab = activeTab === 'enhance';
  return (
    <div className="page-shell">
      <main className="card">
        <div className="top-nav">
          <button type="button" className={activeTab === 'converter' ? 'tab active-tab' : 'tab'} onClick={() => setActiveTab('converter')}>
            Conversão
          </button>
          <button type="button" className={activeTab === 'enhance' ? 'tab active-tab' : 'tab'} onClick={() => setActiveTab('enhance')}>
            Melhoria de Imagem
          </button>
        </div>

        <div className="hero">
          <div>
            <span className="eyebrow">{isEnhanceTab ? 'Aprimore seus visuais' : 'Melhore suas imagens'}</span>
            <h1>{isEnhanceTab ? 'Aba exclusiva para melhorar a qualidade da imagem' : 'Conversor de imagens para PNG com redimensionamento e melhoria.'}</h1>
            <p>{isEnhanceTab ? 'Envie ou cole um link e escolha a força da melhoria. Veja o resultado com comparação antes/depois.' : 'Envie um arquivo ou cole um link, escolha o tamanho e a qualidade, e veja o resultado em seguida.'}</p>
          </div>
          <div className={isEnhanceTab ? 'hero-preview hero-preview-split' : 'hero-preview'}>
            {isEnhanceTab && result ? (
              <>
                <div className="preview-card">
                  <div className="preview-card-title">Antes</div>
                  <img src={result.originalUrl} alt="Antes" />
                </div>
                <div className="preview-card">
                  <div className="preview-card-title">Depois</div>
                  <img src={result.url} alt="Depois" />
                </div>
              </>
            ) : previewSrc ? (
              <div className="live-preview-wrapper">
                <div className="preview-heading">
                  <div className="preview-card-title">Prévia em tempo real</div>
                  {nativeDimensions && <div className="native-dimensions">Original: {nativeDimensions.width} x {nativeDimensions.height} px</div>}
                </div>
                <canvas ref={previewCanvasRef} className="preview-canvas" />
                {previewError && <div className="alert preview-alert">{previewError}</div>}
                <div className="live-preview-meta">
                  {width && height ? (
                    <p>{`Saída estimada: ${rotation === '90' || rotation === '270' ? `${height}x${width}` : `${width}x${height}`} px`}</p>
                  ) : (
                    <p>Informe largura e altura para ver a prévia completa.</p>
                  )}
                  <p>{`Modo: ${resizeMode === 'contain' ? 'Manter inteira com bordas' : 'Cobrir sem bordas'}`}</p>
                </div>
              </div>
            ) : (
              <div className="empty-preview">Pré-visualização aparecerá aqui</div>
            )}
          </div>
        </div>

        <form className="form-grid" onSubmit={handleSubmit}>
          <label>
            URL da imagem
            <input type="text" inputMode="url" value={imageUrl} onChange={onImageUrlChange} placeholder="Cole um link de imagem, Pinterest ou Google Drive" />
          </label>

          <label className="file-upload-button">
            <span>{file ? `Arquivo: ${file.name}` : 'Selecionar arquivo'}</span>
            <input type="file" accept="image/*" onChange={onFileChange} />
          </label>

          <label>
            Largura (px)
            <input type="number" min="1" max="3840" value={width} onChange={(e) => setWidth(e.target.value)} placeholder="Ex: 1920" />
            <span className="field-note">Máx 3840px</span>
          </label>

          <label>
            Altura (px)
            <input type="number" min="1" max="2160" value={height} onChange={(e) => setHeight(e.target.value)} placeholder="Ex: 1080" />
            <span className="field-note">Máx 2160px</span>
          </label>

          <label>
            Rotação
            <select value={rotation} onChange={(e) => setRotation(e.target.value)}>
              <option value="0">0°</option>
              <option value="90">90°</option>
              <option value="180">180°</option>
              <option value="270">270°</option>
            </select>
            <span className="field-note">Gira a imagem para horizontal/vertical</span>
          </label>

          <label>
            Modo de redimensionamento
            <select value={resizeMode} onChange={(e) => setResizeMode(e.target.value)}>
              <option value="cover">Cobrir sem bordas</option>
              <option value="contain">Manter inteira com bordas</option>
            </select>
            <span className="field-note">Sem bordas: imagem cobre o quadro, mantendo proporção</span>
          </label>

          <label>
            {isEnhanceTab ? 'Nível de melhoria' : 'Melhorar qualidade'}
            <select value={enhance} onChange={(e) => setEnhance(e.target.value)}>
              {enhanceOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>

          <label>
            Formato de saída
            <select value={outputFormat} onChange={(e) => setOutputFormat(e.target.value)}>
              <option value="png">PNG</option>
              <option value="jpeg">JPEG</option>
              <option value="webp">WEBP</option>
            </select>
          </label>

          <button type="submit" className="submit-button">{loading ? 'Processando...' : isEnhanceTab ? 'Melhorar imagem' : 'Converter imagem'}</button>
        </form>

        {error && <div className="alert">{error}</div>}

        {result && (
          <>
            <section className="result-grid">
              <div className="result-card">
                <h2>Original</h2>
                <div className="result-image"><img src={result.originalUrl || previewSrc} alt="Original" /></div>
              </div>
              <div className="result-card">
                <h2>Convertido</h2>
                <div className="result-image"><img src={result.url} alt="Convertido" /></div>
              </div>
            </section>
            <div className="download-row">
              <a className="download-button" href={result.url} download={`converted.${result.outputFormat}`}>
                Baixar {result.outputFormat.toUpperCase()}
              </a>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

export default App;
