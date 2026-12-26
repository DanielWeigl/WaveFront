/** Renders examples without grid, axes and panels. Controlled by previews.mjs. */
import MeshWorker from '../src/worker?worker';
import { EXAMPLE_IDS, example } from '../src/model';
import { Viewer } from '../src/viewer';

const viewer = new Viewer(document.getElementById('view')!, () => ({ l: 0, r: 0, t: 0, b: 0 })) as any;
Object.assign(window, {
  ids: EXAMPLE_IDS,
  /** Returns the picture as a data URL. */
  render: (id: string) => new Promise<string>((done, fail) => {
    const design = example(id), worker = new MeshWorker(); // a fresh one always sends its mesh
    worker.onmessage = ({ data }) => {
      worker.terminate();
      if (!data.result?.mesh || Object.keys(data.result.errors).length) { fail(new Error(`${id}: ${data.error ?? data.fatal ?? JSON.stringify(data.result?.errors)}`)); return; }
      viewer.setSize(design.size); viewer.deco.visible = false; viewer.set('mesh', data.result.mesh); viewer.resize(); viewer.look('frei');
      viewer.prepare(); viewer.r.render(viewer.scene, viewer.cam); done(viewer.r.domElement.toDataURL());
    };
    worker.postMessage({ id: 1, design, lang: 'en' });
  }),
});
