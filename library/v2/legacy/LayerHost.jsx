/**
 * =============================================================================
 * v2/legacy/LayerHost.jsx — 1.5's <GlassLayerHost> on 2.0
 * =============================================================================
 * In 1.5 the glass of a layer ("modal", "top"…) was drawn by one WebGL canvas
 * per layer, and <GlassLayerHost layer="modal"> told the provider where to put
 * that canvas (inside an open dialog, so the dialog's glass sits in it).
 *
 * 2.0 draws every glass inside its own element (v2/engine/attachGlass.js),
 * so glass is always in the right stacking context by itself and there are
 * no layer canvases to host. The component stays so 1.5 code keeps working:
 * it renders its element (`as`, default "div") with its children and props,
 * and nothing else. `layer` is accepted and ignored.
 * =============================================================================
 */
import { forwardRef } from 'react';

export const GlassLayerHost = forwardRef(function GlassLayerHost({ as: Tag = 'div', layer, children, ...rest }, ref) {
  void layer; // (1.5: which layer's canvas lived here; 2.0 has none)
  return (
    <Tag ref={ref} {...rest}>
      {children}
    </Tag>
  );
});
