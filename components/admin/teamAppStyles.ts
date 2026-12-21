// Shared styles for the Scramble team app screens (/admin/app/*)
export const appStyles = `
  .ta-root {
    min-height: 100dvh; background: #f4f8ff; color: #16243a;
    padding: calc(env(safe-area-inset-top) + 14px) 0 calc(env(safe-area-inset-bottom) + 92px);
    -webkit-tap-highlight-color: transparent;
  }
  .ta-center { min-height: 100dvh; display: flex; align-items: center; justify-content: center; color: #5a6b82; }
  .ta-header { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; padding: 12px 20px 8px; max-width: 640px; margin: 0 auto; }
  .ta-hello { font-size: 24px; font-weight: 800; letter-spacing: -0.5px; margin: 0; }
  .ta-date { font-size: 14px; color: #8a97ab; margin: 2px 0 0; }
  .ta-scope { display: flex; background: rgba(45,127,224,0.1); border-radius: 999px; padding: 3px; flex-shrink: 0; }
  .ta-scope button { border: none; background: transparent; padding: 8px 12px; border-radius: 999px; font-family: inherit; font-size: 13px; font-weight: 700; color: #4a5a72; min-height: 36px; }
  .ta-scope button.on { background: #2d7fe0; color: white; }
  .ta-main { max-width: 640px; margin: 0 auto; padding: 8px 20px 0; display: flex; flex-direction: column; gap: 18px; }
  .ta-muted { color: #8a97ab; text-align: center; padding: 40px 0; }
  .ta-error { background: rgba(192,57,43,0.1); color: #a12c1f; border-radius: 12px; padding: 12px 14px; font-size: 14px; font-weight: 600; }
  .ta-note { font-size: 14px; color: #5a6b82; line-height: 1.5; margin: 0 0 4px; }

  .ta-progress { background: linear-gradient(135deg, #4a9eff 0%, #2d7fe0 100%); color: white; border-radius: 20px; padding: 18px 20px; box-shadow: 0 10px 26px rgba(45,127,224,0.28); }
  .ta-progress-top { display: flex; justify-content: space-between; font-size: 16px; margin-bottom: 12px; }
  .ta-bar { height: 8px; background: rgba(255,255,255,0.28); border-radius: 999px; overflow: hidden; }
  .ta-bar div { height: 100%; background: white; border-radius: 999px; transition: width 0.3s; }

  .ta-section-title { font-size: 13px; font-weight: 800; letter-spacing: 1px; text-transform: uppercase; color: #8a97ab; margin: 0 0 8px; display: flex; gap: 8px; }
  .ta-section-title span { color: #2d7fe0; }
  .ta-section-title.late, .ta-section-title.late span { color: #c0392b; }
  .ta-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
  .ta-empty, .ta-empty-block { color: #8a97ab; font-size: 14px; background: rgba(255,255,255,0.7); border: 1px dashed rgba(122,178,255,0.4); border-radius: 16px; padding: 18px; text-align: center; list-style: none; }

  .ta-task { display: flex; gap: 12px; align-items: flex-start; background: white; border: 1px solid rgba(122,178,255,0.2); border-radius: 16px; padding: 12px 14px; box-shadow: 0 4px 14px rgba(45,127,224,0.05); }
  .ta-task.done { opacity: 0.55; }
  .ta-task.done .ta-task-title { text-decoration: line-through; }
  .ta-check { flex-shrink: 0; width: 32px; height: 32px; border-radius: 50%; border: 2px solid #b5c8e4; background: white; color: white; font-size: 18px; font-weight: 800; display: flex; align-items: center; justify-content: center; padding: 0; }
  .ta-task.done .ta-check { background: #1a8a4f; border-color: #1a8a4f; }
  .ta-task-body { flex: 1; min-width: 0; text-align: left; background: none; border: none; padding: 0; font-family: inherit; color: inherit; display: flex; flex-direction: column; gap: 8px; }
  .ta-task-title { font-size: 16px; font-weight: 600; line-height: 1.35; }
  .ta-chips { display: flex; gap: 6px; flex-wrap: wrap; }
  .ta-chip { font-size: 12px; font-weight: 700; color: #4a5a72; background: rgba(45,127,224,0.09); padding: 3px 10px; border-radius: 999px; }
  .ta-chip.client { color: #2d7fe0; }
  .ta-chip.owner { color: #17653a; background: #ddf3e6; }
  .ta-chip.late { color: #a12c1f; background: #fbe0dc; }
  .ta-chip.kind { color: #8a5a00; background: #fdf0d5; }

  .ta-weeknav { display: flex; align-items: center; justify-content: space-between; text-align: center; }
  .ta-weeknav > button { width: 44px; height: 44px; border-radius: 50%; border: none; background: white; font-size: 24px; color: #2d7fe0; box-shadow: 0 4px 12px rgba(45,127,224,0.1); }
  .ta-weeknav strong { display: block; font-size: 16px; }
  .ta-link { background: none; border: none; color: #2d7fe0; font-family: inherit; font-size: 13px; font-weight: 700; padding: 4px; }
  .ta-strip { display: grid; grid-template-columns: repeat(7, 1fr); gap: 6px; }
  .ta-day { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 10px 0; border-radius: 16px; border: 1px solid rgba(122,178,255,0.2); background: white; font-family: inherit; color: #16243a; min-height: 78px; }
  .ta-day-name { font-size: 12px; font-weight: 700; color: #8a97ab; }
  .ta-day-num { font-size: 18px; font-weight: 800; }
  .ta-day-dot { font-size: 11px; font-weight: 800; color: #2d7fe0; min-height: 16px; }
  .ta-day.today .ta-day-num { color: #2d7fe0; }
  .ta-day.sel { background: #2d7fe0; border-color: #2d7fe0; color: white; }
  .ta-day.sel .ta-day-name, .ta-day.sel .ta-day-num, .ta-day.sel .ta-day-dot { color: white; }

  .ta-card { background: white; border: 1px solid rgba(122,178,255,0.2); border-radius: 18px; padding: 18px; display: flex; flex-direction: column; gap: 10px; box-shadow: 0 4px 14px rgba(45,127,224,0.05); }
  .ta-card-title { font-size: 17px; font-weight: 800; margin: 0; }
  .ta-card-summary { font-size: 15px; line-height: 1.5; margin: 0; }
  .ta-card-rec { font-size: 14px; line-height: 1.5; color: #3a4a62; margin: 0; }
  .ta-card-actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 4px; }
  .ta-btn { flex: 1; min-height: 48px; padding: 0 18px; border-radius: 14px; border: 1px solid rgba(45,127,224,0.3); background: white; color: #2d7fe0; font-family: inherit; font-size: 16px; font-weight: 700; }
  .ta-btn.primary { background: linear-gradient(135deg, #4a9eff 0%, #2d7fe0 100%); border: none; color: white; box-shadow: 0 6px 16px rgba(74,158,255,0.3); }
  .ta-btn.danger { color: #c0392b; border-color: rgba(192,57,43,0.3); }
  .ta-btn:disabled { opacity: 0.55; }
  .ta-steps { margin: 0; padding-left: 20px; font-size: 14px; color: #4a5a72; line-height: 1.6; }
  .ta-row-link { display: block; width: 100%; text-align: left; background: none; border: none; font-family: inherit; font-size: 16px; font-weight: 700; color: #2d7fe0; text-decoration: none; padding: 10px 0; }
  .ta-row-link.out { color: #c0392b; }

  .ta-fab { position: fixed; right: 20px; bottom: calc(env(safe-area-inset-bottom) + 84px); width: 58px; height: 58px; border-radius: 50%; border: none; background: linear-gradient(135deg, #4a9eff 0%, #2d7fe0 100%); color: white; font-size: 32px; line-height: 1; box-shadow: 0 10px 24px rgba(45,127,224,0.4); z-index: 20; }
  .ta-tabs { position: fixed; left: 0; right: 0; bottom: 0; z-index: 30; display: flex; justify-content: space-around; background: rgba(255,255,255,0.94); backdrop-filter: blur(12px); border-top: 1px solid rgba(122,178,255,0.25); padding: 8px 8px calc(env(safe-area-inset-bottom) + 8px); }
  .ta-tabs button { flex: 1; max-width: 120px; background: none; border: none; font-family: inherit; font-size: 12px; font-weight: 700; color: #8a97ab; display: flex; flex-direction: column; align-items: center; gap: 2px; min-height: 52px; }
  .ta-tabs button.on { color: #2d7fe0; }
  .ta-tab-icon { font-size: 20px; line-height: 1.2; }

  .ta-sheet-backdrop { position: fixed; inset: 0; background: rgba(16,30,52,0.4); z-index: 40; display: flex; align-items: flex-end; justify-content: center; }
  .ta-sheet { width: 100%; max-width: 640px; background: white; border-radius: 24px 24px 0 0; padding: 12px 20px calc(env(safe-area-inset-bottom) + 20px); display: flex; flex-direction: column; gap: 12px; max-height: 90dvh; overflow-y: auto; }
  .ta-sheet-grip { width: 44px; height: 5px; border-radius: 999px; background: #d3dff2; margin: 0 auto 4px; }
  .ta-field { display: flex; flex-direction: column; gap: 6px; font-size: 13px; font-weight: 700; color: #4a5a72; }
  .ta-input { width: 100%; min-height: 48px; padding: 0 14px; border-radius: 14px; border: 1px solid rgba(122,178,255,0.4); background: #f8fbff; font-family: inherit; font-size: 16px; color: #16243a; }
`;
