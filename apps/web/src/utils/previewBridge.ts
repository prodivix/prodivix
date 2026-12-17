/**
 * Wraps instrumented HTML with an isolated preview-only click-to-select & highlight
 * bridge script for `<iframe srcDoc>`. Never mutates the canonical source code.
 */
export const injectPreviewInspectorBridge = (
  instrumentedHtml: string,
  inspectMode: boolean,
  selectedNodeId: string | null
): string => {
  const initialSelected = JSON.stringify(selectedNodeId);
  const bridgeSnippet = `
<style data-prodivix-bridge="true">
  [data-prodivix-hover="true"] {
    outline: 1.5px dashed #111827 !important;
    outline-offset: 2px !important;
  }
  [data-prodivix-selected="true"] {
    outline: 2px solid #0a0a0a !important;
    outline-offset: 2px !important;
    box-shadow: 0 0 0 4px rgba(10, 10, 10, 0.12) !important;
  }
</style>
<script data-prodivix-bridge="true">
  (function () {
    var inspectActive = ${inspectMode ? 'true' : 'false'};
    var hoveredEl = null;
    var selectedEl = null;

    function clearHover() {
      if (hoveredEl) {
        hoveredEl.removeAttribute('data-prodivix-hover');
        hoveredEl = null;
      }
    }

    function applySelected(nodeId) {
      if (selectedEl) {
        selectedEl.removeAttribute('data-prodivix-selected');
        selectedEl = null;
      }
      if (!nodeId) return;
      var target = document.querySelector('[data-pir-id="' + CSS.escape(nodeId) + '"]');
      if (target) {
        selectedEl = target;
        selectedEl.setAttribute('data-prodivix-selected', 'true');
      }
    }

    document.addEventListener('mouseover', function (event) {
      if (!inspectActive) return;
      var el = event.target instanceof Element ? event.target.closest('[data-pir-id]') : null;
      if (el === hoveredEl) return;
      clearHover();
      if (el) {
        hoveredEl = el;
        hoveredEl.setAttribute('data-prodivix-hover', 'true');
      }
    }, true);

    document.addEventListener('mouseout', function () {
      if (!inspectActive) return;
      clearHover();
    }, true);

    document.addEventListener('click', function (event) {
      if (!inspectActive) return;
      var el = event.target instanceof Element ? event.target.closest('[data-pir-id]') : null;
      if (!el) return;
      event.preventDefault();
      event.stopPropagation();
      var nodeId = el.getAttribute('data-pir-id');
      if (nodeId) {
        applySelected(nodeId);
        window.parent.postMessage({ type: 'prodivix:pir-select', nodeId: nodeId }, '*');
      }
    }, true);

    window.addEventListener('message', function (event) {
      var data = event.data;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'prodivix:pir-highlight') {
        applySelected(typeof data.nodeId === 'string' ? data.nodeId : null);
      } else if (data.type === 'prodivix:inspect-mode') {
        inspectActive = Boolean(data.enabled);
        if (!inspectActive) clearHover();
      }
    });

    applySelected(${initialSelected});
  })();
</script>`;

  const closingBodyIndex = instrumentedHtml.lastIndexOf('</body>');
  if (closingBodyIndex !== -1) {
    return (
      instrumentedHtml.slice(0, closingBodyIndex) +
      bridgeSnippet +
      instrumentedHtml.slice(closingBodyIndex)
    );
  }
  return `${instrumentedHtml}\n${bridgeSnippet}`;
};
