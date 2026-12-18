import React from 'react';
import { GeneralLoader } from './GeneralLoader';

interface PrintLoaderProps {
  title: string;
  description: string;
  motionPaused?: boolean;
}

export const PrintLoader: React.FC<PrintLoaderProps> = ({
  title,
  description,
  motionPaused = false,
}) => {
  return (
    <GeneralLoader
      variant="panel"
      title={title}
      subtitle={description}
      motionPaused={motionPaused}
    />
  );
};
