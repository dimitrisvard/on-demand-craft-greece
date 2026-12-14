// 3D preview of a part file (rebuild Phase 1.8 logic, moved here unchanged in p5-quote-design): parts centred on
// their bounding box, camera and near/far fitted to the size (src/lib/cameraFit.ts), STEP through occt-import-js,
// STL and OBJ loaders, a fallback when the file cannot be read, and an expand button. Only the colours changed.
import React, { useState, useEffect, useMemo, Suspense, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Canvas, useLoader, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
// @ts-expect-error: no types for STLLoader
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader';
// @ts-expect-error: no types for OBJLoader
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader';
// @ts-expect-error: no types for BufferGeometryUtils
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils';
import { BufferGeometry, Float32BufferAttribute, MeshPhongMaterial, Color, DoubleSide, Vector3, Box3 } from 'three';
import { Box as BoxIcon, Maximize2, Minimize2 } from 'lucide-react';
import { fitCameraToBox } from '@/lib/cameraFit';

// ── Darker material for embedded viewer ──
const darkCadMaterial = new MeshPhongMaterial({
  color: new Color('#8A9498'),
  specular: new Color('#333333'),
  shininess: 50,
  side: DoubleSide,
});

function smoothGeo(geom: BufferGeometry): BufferGeometry {
  try { const m = mergeVertices(geom); m.computeVertexNormals(); return m; }
  catch { geom.computeVertexNormals(); return geom; }
}

// OCCT loader
let occtP: Promise<any> | null = null;
function loadOcct(): Promise<any> {
  if (!occtP) {
    occtP = new Promise((resolve, reject) => {
      if ((window as any).occtimportjs) { resolve((window as any).occtimportjs()); return; }
      const existing = document.querySelector('script[src="/occt-import-js.js"]');
      if (existing) {
        const c = setInterval(() => { if ((window as any).occtimportjs) { clearInterval(c); resolve((window as any).occtimportjs()); } }, 100);
        setTimeout(() => { clearInterval(c); reject(new Error('timeout')); }, 15000);
        return;
      }
      const s = document.createElement('script');
      s.src = '/occt-import-js.js';
      s.onload = () => {
        const c = setInterval(() => { if ((window as any).occtimportjs) { clearInterval(c); resolve((window as any).occtimportjs()); } }, 100);
        setTimeout(() => { clearInterval(c); reject(new Error('timeout')); }, 15000);
      };
      s.onerror = () => reject(new Error('Failed to load occt'));
      document.head.appendChild(s);
    });
  }
  return occtP;
}

type Dims = { x: number; y: number; z: number };

/** Points the camera and the orbit controls at the origin (where the part has been moved) and fits it to the part. */
function useFitCamera(size: Dims | null) {
  const { camera, controls, size: viewport } = useThree() as any;
  useEffect(() => {
    if (!size) return;
    const fit = fitCameraToBox(size, camera.fov ?? 40, viewport.width / Math.max(viewport.height, 1));
    camera.position.set(...fit.position);
    camera.near = fit.near;
    camera.far = fit.far;
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    if (controls) {
      controls.target.set(0, 0, 0);
      controls.minDistance = fit.radius * 0.2;
      controls.maxDistance = fit.distance * 6;
      controls.update();
    }
  }, [size, camera, controls, viewport.width, viewport.height]);
}

// Inline STL viewer for embedded canvas
function EmbeddedSTL({ url, onDims }: { url: string; onDims: (d: Dims) => void }) {
  const geometry = useLoader(STLLoader, url) as BufferGeometry;
  const dims = useMemo(() => {
    geometry.computeBoundingBox(); geometry.center();
    const s = new Vector3(); geometry.boundingBox!.getSize(s);
    return { x: s.x, y: s.y, z: s.z };
  }, [geometry]);
  useEffect(() => { onDims(dims); }, [dims, onDims]);
  useFitCamera(dims);
  return <mesh geometry={geometry} material={darkCadMaterial} />;
}

// Inline OBJ viewer (OBJ files were previously sent through the STL loader, which cannot read them)
function EmbeddedOBJ({ url, onDims }: { url: string; onDims: (d: Dims) => void }) {
  const object = useLoader(OBJLoader, url) as any;
  const { dims, offset } = useMemo(() => {
    object.traverse((child: any) => { if (child.isMesh) child.material = darkCadMaterial; });
    const box = new Box3().setFromObject(object);
    const c = new Vector3(), s = new Vector3();
    box.getCenter(c); box.getSize(s);
    return { dims: { x: s.x, y: s.y, z: s.z }, offset: [-c.x, -c.y, -c.z] as [number, number, number] };
  }, [object]);
  useEffect(() => { onDims(dims); }, [dims, onDims]);
  useFitCamera(dims);
  return <primitive object={object} position={offset} />;
}

// Inline STEP viewer for embedded canvas
function EmbeddedSTEP({ url, onDims, onError }: { url: string; onDims: (d: Dims) => void; onError: () => void }) {
  const [geoms, setGeoms] = useState<BufferGeometry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const occt = await loadOcct();
        const resp = await fetch(url);
        if (!resp.ok) throw new Error('fetch fail');
        const buf = await resp.arrayBuffer();
        const res = occt.ReadStepFile(new Uint8Array(buf), { linearDeflection: 0.001, linearDeflectionType: 'bounding_box_ratio' });
        if (!res.success) throw new Error('parse fail');
        if (cancelled) return;
        setGeoms((res.meshes || []).map((m: any) => {
          const g = new BufferGeometry();
          g.setAttribute('position', new Float32BufferAttribute(m.attributes.position.array, 3));
          if (m.index) g.setIndex(Array.from(m.index.array));
          return smoothGeo(g);
        }));
      } catch { if (!cancelled) { setError(true); onError(); } }
      finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [url, onError]);
  const fit = useMemo(() => {
    if (geoms.length === 0) return null;
    const box = new Box3();
    geoms.forEach(g => { g.computeBoundingBox(); if (g.boundingBox) box.union(g.boundingBox); });
    const center = new Vector3(), size = new Vector3();
    box.getCenter(center); box.getSize(size);
    return { dims: { x: size.x, y: size.y, z: size.z }, offset: [-center.x, -center.y, -center.z] as [number, number, number] };
  }, [geoms]);
  useEffect(() => { if (fit) onDims(fit.dims); }, [fit, onDims]);
  useFitCamera(fit ? fit.dims : null);
  if (loading || error || !fit) return null;
  // The group is moved so the part's centre sits on the origin, where the camera and the controls look.
  return (
    <group position={fit.offset}>
      {geoms.map((g, i) => <mesh key={i} geometry={g} material={darkCadMaterial} />)}
    </group>
  );
}

const isViewableSTL = (n: string) => /\.stl$/i.test(n);
const isViewableSTEP = (n: string) => /\.(step|stp)$/i.test(n);
const isViewableDXF = (n: string) => /\.dxf$/i.test(n);
const isViewableOBJ = (n: string) => /\.obj$/i.test(n);
const isViewable3D = (n: string) => isViewableSTL(n) || isViewableSTEP(n) || isViewableOBJ(n);

// Embedded 3D preview panel - shows first 3D file from the files array
function Embedded3DPreview({ files, onDimensionsChange }: { files: File[]; onDimensionsChange?: (dims: { x: number; y: number; z: number }) => void }) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [dims, setDims] = useState<{ x: number; y: number; z: number } | null>(null);
  const [previewFileName, setPreviewFileName] = useState<string | null>(null);
  const { t } = useTranslation();
  const [previewFailed, setPreviewFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const onPreviewError = useCallback(() => setPreviewFailed(true), []);

  const first3DFile = useMemo(() => {
    if (!files || files.length === 0) return null;
    return files.find((f: File) => isViewable3D(f.name)) || null;
  }, [files]);

  const firstDxfFile = useMemo(() => {
    if (!files || files.length === 0) return null;
    if (first3DFile) return null;
    return files.find((f: File) => isViewableDXF(f.name)) || null;
  }, [files, first3DFile]);

  useEffect(() => {
    if (blobUrl) {
      URL.revokeObjectURL(blobUrl);
    }
    setDims(null);
    setPreviewFailed(false);
    if (first3DFile) {
      const url = URL.createObjectURL(first3DFile);
      setBlobUrl(url);
      setPreviewFileName(first3DFile.name);
    } else {
      setBlobUrl(null);
      setPreviewFileName(null);
    }
    return () => {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [first3DFile]);

  useEffect(() => {
    if (dims && onDimensionsChange) onDimensionsChange(dims);
  }, [dims, onDimensionsChange]);

  const sizeLine = dims ? `${dims.x.toFixed(1)} × ${dims.y.toFixed(1)} × ${dims.z.toFixed(1)} mm` : null;

  if (firstDxfFile) {
    return (
      <div className="h-full min-h-[200px] bg-mh-desk flex flex-col items-center justify-center px-4 text-center">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#0369A1" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
          <polyline points="14 2 14 8 20 8"/>
          <line x1="16" y1="13" x2="8" y2="13"/>
          <line x1="16" y1="17" x2="8" y2="17"/>
        </svg>
        <span className="text-sm font-semibold mt-2">{t('mh_q_preview_2d', '2D drawing')}</span>
        <span className="text-sm text-mh-muted">{t('mh_q_preview_2d_text', 'Flat drawings have no 3D preview. An engineer opens the file.')}</span>
      </div>
    );
  }

  if (!first3DFile || !blobUrl) {
    return (
      <div className="h-full min-h-[200px] bg-mh-desk flex flex-col items-center justify-center px-4 text-center">
        <BoxIcon className="h-8 w-8 text-mh-teal mb-2" aria-hidden="true" />
        <span className="text-sm text-mh-muted">{t('mh_q_preview_none', 'No 3D preview for this file type. An engineer opens the file.')}</span>
      </div>
    );
  }

  if (previewFailed) {
    return (
      <div className="h-full min-h-[200px] md:min-h-[280px] bg-mh-desk flex flex-col items-center justify-center px-4 text-center">
        <BoxIcon className="h-8 w-8 text-mh-teal mb-2" aria-hidden="true" />
        <span className="text-sm font-semibold">{t('quote_preview_unavailable', 'Preview not available for this file')}</span>
        <span className="text-sm text-mh-muted mt-1">{t('quote_preview_unavailable_desc', '{{name}} is still attached and an engineer will open it.', { name: previewFileName })}</span>
      </div>
    );
  }

  return (
    <div className={expanded ? 'fixed inset-0 z-50 bg-white p-4 flex flex-col' : 'flex flex-col h-full'}>
      <div className="relative flex-1 min-h-0 overflow-hidden bg-mh-desk w-full min-h-[240px] md:min-h-[280px]">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="absolute right-2 top-2 z-10 inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-[8px] border border-mh-rule-strong bg-white text-mh-slate transition-colors duration-150 hover:border-mh-teal hover:text-mh-teal"
          aria-label={expanded ? t('quote_preview_close_large', 'Close the large preview') : t('quote_preview_open_large', 'Open a large preview')}
        >
          {expanded ? <Minimize2 className="h-4 w-4" aria-hidden="true" /> : <Maximize2 className="h-4 w-4" aria-hidden="true" />}
        </button>
        <Suspense
          fallback={
            <div className="flex items-center justify-center h-full w-full text-sm text-mh-muted">{t('quote_preview_loading', 'Loading preview')}</div>
          }
        >
          <Canvas
            camera={{ position: [5, 5, 5], fov: 40, near: 0.01, far: 100000 }}
            style={{ width: '100%', height: '100%', minHeight: 240 }}
            gl={{ antialias: true, alpha: true }}
            aria-label={t('mh_q_preview_label', '3D preview of {{name}}', { name: previewFileName })}
            role="img"
          >
            <ambientLight intensity={0.6} />
            <directionalLight position={[5, 10, 7]} intensity={1} />
            <directionalLight position={[-5, -3, -5]} intensity={0.3} />
            {previewFileName && isViewableSTL(previewFileName) && (
              <EmbeddedSTL url={blobUrl} onDims={setDims} />
            )}
            {previewFileName && isViewableSTEP(previewFileName) && (
              <EmbeddedSTEP url={blobUrl} onDims={setDims} onError={onPreviewError} />
            )}
            {previewFileName && isViewableOBJ(previewFileName) && (
              <EmbeddedOBJ url={blobUrl} onDims={setDims} />
            )}
            <OrbitControls makeDefault enableZoom={true} enablePan={true} />
          </Canvas>
        </Suspense>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-mh-rule px-3 py-2 text-[13px]">
        <span className="text-mh-muted">{t('mh_q_preview_hint', 'Drag to rotate, scroll to zoom')}</span>
        {sizeLine && (
          <span className="font-mono font-semibold text-mh-graphite">
            <span className="sr-only">{t('mh_q_detected_size', 'Detected size')}: </span>{sizeLine}
          </span>
        )}
      </div>
    </div>
  );
}

export default Embedded3DPreview;
