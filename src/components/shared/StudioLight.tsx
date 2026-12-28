// The surroundings a part reflects in the 3D viewers: soft boxes above and beside it, drawn once in the browser. Nothing
// is downloaded (before: a picture from raw.githack.com, a host that is not ours).
import { Environment, Lightformer } from '@react-three/drei';

export function StudioLight({ intensity = 1 }: { intensity?: number }) {
  return (
    <Environment resolution={128} frames={1}>
      <color attach="background" args={['#3b4146']} />
      <Lightformer form="rect" intensity={3 * intensity} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[8, 8, 1]} />
      <Lightformer form="rect" intensity={1.8 * intensity} position={[-6, 2, 2]} rotation-y={Math.PI / 2} scale={[6, 4, 1]} />
      <Lightformer form="rect" intensity={1.4 * intensity} position={[6, 1, 3]} rotation-y={-Math.PI / 2} scale={[6, 4, 1]} />
      <Lightformer form="rect" intensity={1 * intensity} position={[0, 1, 7]} rotation-y={Math.PI} scale={[8, 3, 1]} />
    </Environment>
  );
}
