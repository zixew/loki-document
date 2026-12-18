import { useCallback, useEffect, useRef, useState } from 'react';
import type { OutputArtifact } from '@/domain/entities/Document';
import { createArtifactObjectUrl } from '../utils/fileHelpers';

export interface ArtifactBundle {
  primaryArtifact: OutputArtifact;
  individualArtifacts: OutputArtifact[];
}

export interface BundleUrls {
  primary: string;
  individuals: string[];
}

export function useArtifactUrl() {
  const [artifact, setArtifactState] = useState<OutputArtifact | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (url) {
        URL.revokeObjectURL(url);
      }
    };
  }, [url]);

  const setArtifact = useCallback((nextArtifact: OutputArtifact) => {
    if (!isMountedRef.current) {
      return;
    }
    const nextUrl = createArtifactObjectUrl(nextArtifact);
    setArtifactState(nextArtifact);
    setUrl(nextUrl);
  }, []);

  const clear = useCallback(() => {
    setArtifactState(null);
    setUrl(null);
  }, []);

  return { artifact, url, setArtifact, clear };
}

export function useArtifactBundleUrls<T extends ArtifactBundle>() {
  const [result, setResultState] = useState<T | null>(null);
  const [urls, setUrls] = useState<BundleUrls | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (urls) {
        URL.revokeObjectURL(urls.primary);
        urls.individuals.forEach((u) => URL.revokeObjectURL(u));
      }
    };
  }, [urls]);

  const setBundle = useCallback((nextResult: T) => {
    if (!isMountedRef.current) {
      return;
    }
    const primary = createArtifactObjectUrl(nextResult.primaryArtifact);
    const individuals = nextResult.individualArtifacts.map((art) =>
      createArtifactObjectUrl(art)
    );
    setResultState(nextResult);
    setUrls({ primary, individuals });
  }, []);

  const clear = useCallback(() => {
    setResultState(null);
    setUrls(null);
  }, []);

  return { result, urls, setBundle, clear };
}
