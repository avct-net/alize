"use client";

import type { NewsItem, NewsType } from "./newsTypes";

export interface SavedFavoriteNews {
  id: string;
  title: string;
  newsType: NewsType;
  authorName: string;
  locationLabel: string;
  startDate: string;
  endDate?: string;
  summary: string;
  imageUrl?: string;
  newsIrcScore?: number;
  savedAt: string;
}

export const FAVORITES_CHANGED_EVENT = "alize:favorites-changed";
const TEXT_SCALE_STORAGE_KEY = "alize_reader_text_scale_v1";

export const MIN_TEXT_SCALE = 0.85;
export const MAX_TEXT_SCALE = 1.45;
export const DEFAULT_TEXT_SCALE = 1.0;

function getFavoritesKey(memberAddress?: string | null): string {
  const normalized = memberAddress?.trim().toLowerCase() || "guest";
  return `alize_news_favorites_${normalized}`;
}

export function loadFavoriteNews(
  memberAddress?: string | null,
): SavedFavoriteNews[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(getFavoritesKey(memberAddress));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedFavoriteNews[]) : [];
  } catch {
    return [];
  }
}

export function isNewsFavorited(
  newsId: string,
  memberAddress?: string | null,
): boolean {
  return loadFavoriteNews(memberAddress).some((item) => item.id === newsId);
}

export function toggleFavoriteNews(
  item: NewsItem,
  memberAddress?: string | null,
): { favorited: boolean; items: SavedFavoriteNews[] } {
  const current = loadFavoriteNews(memberAddress);
  const exists = current.some((entry) => entry.id === item.id);
  let next: SavedFavoriteNews[];

  if (exists) {
    next = current.filter((entry) => entry.id !== item.id);
  } else {
    const coverUrl = item.images?.[0]?.url || item.imageUrl;
    const entry: SavedFavoriteNews = {
      id: item.id,
      title: item.title,
      newsType: item.newsType,
      authorName: item.authorName,
      locationLabel: item.locationLabel,
      startDate: item.startDate,
      endDate: item.endDate,
      summary: item.summary,
      imageUrl: coverUrl,
      newsIrcScore: item.newsIrcScore,
      savedAt: new Date().toISOString(),
    };
    next = [entry, ...current];
  }

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        getFavoritesKey(memberAddress),
        JSON.stringify(next),
      );
      window.dispatchEvent(new Event(FAVORITES_CHANGED_EVENT));
    } catch {
      // Ignore storage quota errors
    }
  }

  return { favorited: !exists, items: next };
}

export function removeFavoriteNews(
  newsId: string,
  memberAddress?: string | null,
): SavedFavoriteNews[] {
  const next = loadFavoriteNews(memberAddress).filter(
    (entry) => entry.id !== newsId,
  );
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        getFavoritesKey(memberAddress),
        JSON.stringify(next),
      );
      window.dispatchEvent(new Event(FAVORITES_CHANGED_EVENT));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

export function clampTextScale(value: number): number {
  const clamped = Math.min(MAX_TEXT_SCALE, Math.max(MIN_TEXT_SCALE, value));
  return Math.round(clamped * 100) / 100;
}

export function loadReaderTextScale(): number {
  if (typeof window === "undefined") return DEFAULT_TEXT_SCALE;
  try {
    const raw = window.localStorage.getItem(TEXT_SCALE_STORAGE_KEY);
    if (!raw) return DEFAULT_TEXT_SCALE;
    const num = Number(raw);
    return Number.isFinite(num) ? clampTextScale(num) : DEFAULT_TEXT_SCALE;
  } catch {
    return DEFAULT_TEXT_SCALE;
  }
}

export function saveReaderTextScale(scale: number): number {
  const clamped = clampTextScale(scale);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(TEXT_SCALE_STORAGE_KEY, String(clamped));
    } catch {
      // Ignore storage errors
    }
  }
  return clamped;
}
