/**
 * HistoryControls
 *
 * Undo/Redo toolbar buttons.
 * Interfaces with the score history stack.
 */
import React from 'react';
import { RotateCcw, RotateCw } from 'lucide-react';
import ToolbarButton from './ToolbarButton';

interface HistoryControlsProps {
  canUndo: boolean;
  onUndo: () => void;
  canRedo: boolean;
  onRedo: () => void;
  height?: string;
  variant?: 'default' | 'ghost';
}

const HistoryControls: React.FC<HistoryControlsProps> = ({
  canUndo,
  onUndo,
  canRedo,
  onRedo,
  height = 'h-9',
  variant = 'default',
}) => {
  return (
    <div className="riff-ControlGroup">
      <ToolbarButton
        icon={<RotateCcw size={14} />}
        label="Undo"
        onClick={onUndo}
        disabled={!canUndo}
        height={height}
        variant={variant}
        preventFocus={true}
      />
      <ToolbarButton
        icon={<RotateCw size={14} />}
        label="Redo"
        onClick={onRedo}
        disabled={!canRedo}
        height={height}
        variant={variant}
        preventFocus={true}
      />
    </div>
  );
};

export default HistoryControls;
