import { emptyProject, parseProject } from './edit';
import type { Project } from './model';
const KEY = 'kanto-rail-v1';
/** 編集データ・履歴・自動保存 */
export class Store {
  project: Project = emptyProject(); loadError = false; saveFailed = false;
  private undos: string[] = []; private redos: string[] = []; private last: string;
  constructor(private onChange: () => void) {
    let raw: string | null = null;
    try { raw = localStorage.getItem(KEY); if (raw) this.project = parseProject(JSON.parse(raw)); }
    catch { this.loadError = true; try { if (raw) localStorage.setItem(KEY + '-broken', raw); } catch { /* 退避できなくても編集は続けられる */ } }
    this.last = JSON.stringify(this.project.lines);
  }
  get canUndo() { return this.undos.length > 0; }
  get canRedo() { return this.redos.length > 0; }
  /** いまの状態を1手として確定する */
  commit() {
    const now = JSON.stringify(this.project.lines);
    if (now !== this.last) { this.undos.push(this.last); if (this.undos.length > 200) this.undos.shift(); this.redos = []; this.last = now; this.save(); }
    this.onChange();
  }
  /** 古い形式からの移し替えなど、「元に戻す」に入れない変更を確定する */
  adopt() { this.last = JSON.stringify(this.project.lines); this.save(); }
  /** いまの内容を保存し直す。保存できたかを返す */
  flush() { this.save(); return !this.saveFailed; }
  /** 確定前の変更を捨てる */
  revert() { this.project.lines = JSON.parse(this.last); this.onChange(); }
  undo() { this.travel(this.undos, this.redos); }
  redo() { this.travel(this.redos, this.undos); }
  private travel(from: string[], to: string[]) { const s = from.pop(); if (s === undefined) return; to.push(this.last); this.last = s; this.project.lines = JSON.parse(s); this.save(); this.onChange(); }
  private save() { this.project.updatedAt = new Date().toISOString(); try { localStorage.setItem(KEY, JSON.stringify(this.project)); this.saveFailed = false; } catch { this.saveFailed = true; } }
}
