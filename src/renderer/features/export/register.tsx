import type { FileNode } from '@shared/vault'
import { registerView } from '../../app/view-registry'
import { nameOf } from './build'
import { ExportView } from './ExportView'

let opener: (path: string) => void = () => {}
/** The Export tab for a note or a folder, from wherever asks: the tree's menu, the command palette. */
export const openExport = (path: string): void => opener(path)
export const setExportOpener = (open: (path: string) => void): void => {
  opener = open
}

/** The `export` view: a note or a folder (`state.path`) as a document to save as Word or PDF. */
export function registerExportView(roots: () => readonly FileNode[]): () => void {
  return registerView({
    type: 'export',
    title: 'Export',
    icon: 'file-output',
    getTitle: (state) => (typeof state['path'] === 'string' ? `Export ${nameOf(state['path'])}` : 'Export'),
    render: ({ state, leafId }) =>
      typeof state['path'] === 'string' ? <ExportView key={state['path']} path={state['path']} roots={roots} leafId={leafId} /> : <div />,
  })
}
