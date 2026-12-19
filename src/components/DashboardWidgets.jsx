import React, { useMemo, useRef, useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { AlertTriangle, Activity } from 'lucide-react';
import { FRUIT_INTELLIGENCE, BENEFIT_MAP, COLOR_DEFINITIONS, normalizeFruitName } from '../utils/fruitUtils';
import './DashboardWidgets.css';

import { db } from '../firebase';
import { collection, query, orderBy, limit, onSnapshot } from 'firebase/firestore';
import { getRelativeTime } from '../utils/fruitUtils';

const SPECTRUM_GROUPS = [
    { id: 'red', label: 'Red', hex: '#FF4D4D', glow: 'rgba(255, 77, 77, 0.55)', colors: ['red'], definitionKey: 'red' },
    { id: 'orange', label: 'Orange', hex: '#FF8C00', glow: 'rgba(255, 140, 0, 0.55)', colors: ['orange'], definitionKey: 'orange' },
    { id: 'yellow', label: 'Yellow', hex: '#FDB813', glow: 'rgba(253, 184, 19, 0.55)', colors: ['yellow'], definitionKey: 'yellow' },
    { id: 'green', label: 'Green', hex: '#4CAF50', glow: 'rgba(76, 175, 80, 0.55)', colors: ['green'], definitionKey: 'green' },
    { id: 'blue_purple', label: 'Blue / Purple', hex: '#8B5CF6', glow: 'rgba(139, 92, 246, 0.55)', colors: ['blue', 'purple'], definitionKey: 'purple' },
    { id: 'white', label: 'White', hex: '#94A3B8', glow: 'rgba(148, 163, 184, 0.55)', colors: ['white'], definitionKey: 'white', isWhite: true },
];

const GOAL_PER_COLOR = 3;
const RING_RADIUS = 86;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const SEGMENT_SLOT = RING_CIRCUMFERENCE / SPECTRUM_GROUPS.length;
const SEGMENT_GAP = 12;
const SEGMENT_ARC = SEGMENT_SLOT - SEGMENT_GAP;

const DashboardWidgets = ({ fruits }) => {
    const [selectedColor, setSelectedColor] = useState(null);
    const [hoveredColor, setHoveredColor] = useState(null);
    const [pulsingColors, setPulsingColors] = useState([]);
    const [pulseTick, setPulseTick] = useState(0);
    const prevCountsRef = useRef(null);
    const [feedEvents, setFeedEvents] = useState([]);

    React.useEffect(() => {
        const q = query(
            collection(db, 'public_feed'),
            orderBy('timestamp', 'desc'),
            limit(20)
        );

        const unsubscribe = onSnapshot(q, (snapshot) => {
            const events = snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data(),
                // Convert Firestore Timestamp to Date object if needed for relative time
                timestamp: doc.data().timestamp?.toDate() || new Date()
            }));
            setFeedEvents(events);
        }, (error) => {
            console.warn("Global feed sync error:", error);
        });

        return () => unsubscribe();
    }, []);

    // --- INTELLIGENCE PROCESSING ---
    const intelligence = useMemo(() => {
        const colorsPresent = new Set();
        const benefitCounts = {};
        const expiringItems = [];
        const groupStats = Object.fromEntries(
            SPECTRUM_GROUPS.map(g => [g.id, { count: 0, fruits: new Set() }])
        );

        fruits.forEach(fruit => {
            if (!fruit || !fruit.name) return; // Safety check
            const lowerName = fruit.name.toLowerCase();
            // Simple fuzzy match for knowledge base
            const key = Object.keys(FRUIT_INTELLIGENCE).find(k => lowerName.includes(k));
            const info = FRUIT_INTELLIGENCE[key];

            if (info) {
                colorsPresent.add(info.color);
                const qty = Number(fruit.quantity) || 1;
                const group = SPECTRUM_GROUPS.find(g => g.colors.includes(info.color));
                if (group) {
                    groupStats[group.id].count += qty;
                    groupStats[group.id].fruits.add(normalizeFruitName(fruit.name));
                }
                info.benefits.forEach(b => {
                    benefitCounts[b] = (benefitCounts[b] || 0) + qty;
                });
            }

            // Freshness Logic
            if (fruit.daysRemaining <= 3 && fruit.status !== 'Planned') {
                expiringItems.push(fruit);
            }
        });

        // Consolidate benefits (Top 3)
        const topBenefits = Object.entries(benefitCounts)
            .sort(([, a], [, b]) => b - a)
            .slice(0, 3)
            .map(([key, count]) => ({ ...BENEFIT_MAP[key], count }));

        const spectrumProgress = SPECTRUM_GROUPS.map(group => {
            const stat = groupStats[group.id];
            const ratio = stat.count === 0 ? 0 : Math.min(1, stat.count / GOAL_PER_COLOR);
            return {
                ...group,
                count: stat.count,
                fruits: Array.from(stat.fruits),
                active: stat.count > 0,
                ratio,
            };
        });

        const activeGroupCount = spectrumProgress.filter(g => g.active).length;

        return {
            colors: Array.from(colorsPresent),
            spectrumProgress,
            activeGroupCount,
            topBenefits,
            expiringItems: expiringItems.sort((a, b) => a.daysRemaining - b.daysRemaining) // Most urgent first
        };
    }, [fruits]);

    // Detect newly logged fruits per color group and trigger a glow pulse
    useEffect(() => {
        const currentCounts = Object.fromEntries(
            intelligence.spectrumProgress.map(g => [g.id, g.count])
        );

        if (prevCountsRef.current) {
            const increased = SPECTRUM_GROUPS
                .map(g => g.id)
                .filter(id => (currentCounts[id] || 0) > (prevCountsRef.current[id] || 0));

            if (increased.length > 0) {
                setPulsingColors(increased);
                setPulseTick(t => t + 1);
                const timer = setTimeout(() => setPulsingColors([]), 1400);
                prevCountsRef.current = currentCounts;
                return () => clearTimeout(timer);
            }
        }
        prevCountsRef.current = currentCounts;
    }, [intelligence.spectrumProgress]);

    const focusedGroupId = hoveredColor || selectedColor;
    const focusedGroup = intelligence.spectrumProgress.find(g => g.id === focusedGroupId) || null;
    const selectedGroup = intelligence.spectrumProgress.find(g => g.id === selectedColor) || null;
    const diversityPct = Math.round((intelligence.activeGroupCount / SPECTRUM_GROUPS.length) * 100);

    return (
        <div className="dashboard-widgets-grid">

            {/* Widget 1: The Rainbow Spectrum (Centerpiece) */}
            <div className="dash-widget rainbow-widget glass-panel">
                <div className="widget-header">
                    <div>
                        <h3>Rainbow Spectrum</h3>
                        <span className="widget-subtitle">Interactive Color Diversity Ring</span>
                    </div>
                    <div className="spectrum-score-pill">
                        <span>{intelligence.activeGroupCount}/{SPECTRUM_GROUPS.length} Color Groups</span>
                    </div>
                </div>

                <div className="spectrum-centerpiece">
                    {/* Left: Glowing SVG Diversity Ring */}
                    <div className="spectrum-ring-stage">
                        {/* Ambient breathing glow */}
                        <motion.div
                            className="spectrum-ambient-glow"
                            animate={{
                                scale: focusedGroup || pulsingColors.length > 0 ? [1, 1.12, 1] : [0.96, 1.04, 0.96],
                                opacity: focusedGroup || pulsingColors.length > 0 ? 0.55 : 0.28,
                            }}
                            transition={{
                                duration: focusedGroup || pulsingColors.length > 0 ? 1.4 : 4,
                                repeat: Infinity,
                                ease: 'easeInOut',
                            }}
                            style={{
                                background: focusedGroup
                                    ? `radial-gradient(circle, ${focusedGroup.glow} 0%, transparent 70%)`
                                    : 'conic-gradient(from 0deg, rgba(255,77,77,0.35), rgba(255,140,0,0.35), rgba(253,184,19,0.35), rgba(76,175,80,0.35), rgba(139,92,246,0.35), rgba(148,163,184,0.35), rgba(255,77,77,0.35))',
                            }}
                        />

                        {/* Pulse ripple when a new fruit is logged */}
                        <AnimatePresence>
                            {pulsingColors.length > 0 && (
                                <motion.div
                                    key={`ripple-${pulseTick}`}
                                    className="spectrum-log-ripple"
                                    initial={{ scale: 0.72, opacity: 0.8 }}
                                    animate={{ scale: 1.28, opacity: 0 }}
                                    exit={{ opacity: 0 }}
                                    transition={{ duration: 1.1, ease: 'easeOut' }}
                                    style={{
                                        borderColor: SPECTRUM_GROUPS.find(g => g.id === pulsingColors[0])?.hex || 'var(--color-primary)',
                                    }}
                                />
                            )}
                        </AnimatePresence>

                        <svg className="spectrum-ring-svg" viewBox="0 0 220 220" role="img" aria-label="Color diversity progress ring">
                            {intelligence.spectrumProgress.map((group, idx) => {
                                const isHighlighted = focusedGroupId === group.id;
                                const isPulsing = pulsingColors.includes(group.id);
                                const visualFill = group.active ? Math.max(0.35, group.ratio) : 0;
                                const dashOffset = SEGMENT_ARC * (1 - visualFill);
                                const rotateAngle = -90 + idx * 60 + 4;

                                return (
                                    <g
                                        key={group.id}
                                        transform={`rotate(${rotateAngle} 110 110)`}
                                        style={{ cursor: 'pointer' }}
                                        onMouseEnter={() => setHoveredColor(group.id)}
                                        onMouseLeave={() => setHoveredColor(null)}
                                        onClick={() => setSelectedColor(selectedColor === group.id ? null : group.id)}
                                    >
                                        {/* Inactive Track Arc */}
                                        <circle
                                            cx="110"
                                            cy="110"
                                            r={RING_RADIUS}
                                            fill="none"
                                            stroke={group.hex}
                                            strokeOpacity={isHighlighted ? 0.35 : 0.16}
                                            strokeWidth={isHighlighted ? 18 : 14}
                                            strokeLinecap="round"
                                            strokeDasharray={`${SEGMENT_ARC} ${RING_CIRCUMFERENCE}`}
                                            style={{ transition: 'stroke-width 0.25s ease, stroke-opacity 0.25s ease' }}
                                        />

                                        {/* Active Glowing Progress Arc */}
                                        <motion.circle
                                            cx="110"
                                            cy="110"
                                            r={RING_RADIUS}
                                            fill="none"
                                            stroke={group.hex}
                                            strokeLinecap="round"
                                            strokeDasharray={`${SEGMENT_ARC} ${RING_CIRCUMFERENCE}`}
                                            initial={{ strokeDashoffset: SEGMENT_ARC, strokeOpacity: 0 }}
                                            animate={{
                                                strokeDashoffset: dashOffset,
                                                strokeOpacity: group.active ? 1 : 0,
                                                strokeWidth: isPulsing ? [15, 22, 16] : isHighlighted ? 19 : 15,
                                            }}
                                            transition={{
                                                strokeDashoffset: { type: 'spring', stiffness: 90, damping: 18 },
                                                strokeWidth: { duration: isPulsing ? 0.9 : 0.25 },
                                                strokeOpacity: { duration: 0.3 },
                                            }}
                                            style={{
                                                filter: group.active
                                                    ? `drop-shadow(0 0 ${isHighlighted || isPulsing ? 12 : 6}px ${group.glow})`
                                                    : 'none',
                                            }}
                                        />
                                    </g>
                                );
                            })}
                        </svg>

                        {/* Center Readout */}
                        <div className="spectrum-ring-center">
                            <AnimatePresence mode="wait">
                                {focusedGroup ? (
                                    <motion.div
                                        key={focusedGroup.id}
                                        initial={{ opacity: 0, scale: 0.9 }}
                                        animate={{ opacity: 1, scale: 1 }}
                                        exit={{ opacity: 0, scale: 0.9 }}
                                        transition={{ duration: 0.18 }}
                                        className="spectrum-center-content"
                                    >
                                        <span className="spectrum-center-dot" style={{ backgroundColor: focusedGroup.hex, boxShadow: `0 0 12px ${focusedGroup.glow}` }} />
                                        <div className="spectrum-center-value" style={{ color: focusedGroup.isWhite ? 'var(--color-text)' : focusedGroup.hex }}>
                                            {focusedGroup.count}
                                            <span className="spectrum-center-goal">/{GOAL_PER_COLOR}</span>
                                        </div>
                                        <div className="spectrum-center-label">{focusedGroup.label}</div>
                                    </motion.div>
                                ) : (
                                    <motion.div
                                        key="summary"
                                        initial={{ opacity: 0, scale: 0.92 }}
                                        animate={{ opacity: 1, scale: 1 }}
                                        exit={{ opacity: 0, scale: 0.92 }}
                                        transition={{ duration: 0.18 }}
                                        className="spectrum-center-content"
                                    >
                                        <div className="spectrum-center-value">{diversityPct}%</div>
                                        <div className="spectrum-center-label">Diversity</div>
                                        <div className="spectrum-center-sub">
                                            {intelligence.activeGroupCount >= 4 ? 'Eating the rainbow!' : 'Hover or tap a color'}
                                        </div>
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </div>
                    </div>

                    {/* Right: Per-Color Group Progress Grid */}
                    <div className="spectrum-groups-grid">
                        {intelligence.spectrumProgress.map(group => {
                            const isSelected = selectedColor === group.id;
                            const isHovered = hoveredColor === group.id;
                            const isPulsing = pulsingColors.includes(group.id);

                            return (
                                <motion.button
                                    type="button"
                                    key={group.id}
                                    className={`spectrum-group-card ${group.active ? 'active' : ''} ${isSelected ? 'selected' : ''}`}
                                    onMouseEnter={() => setHoveredColor(group.id)}
                                    onMouseLeave={() => setHoveredColor(null)}
                                    onClick={() => setSelectedColor(isSelected ? null : group.id)}
                                    whileHover={{ y: -2, scale: 1.02 }}
                                    whileTap={{ scale: 0.98 }}
                                    animate={isPulsing ? { scale: [1, 1.06, 1], boxShadow: [`0 0 0px ${group.glow}`, `0 0 22px ${group.glow}`, `0 0 0px ${group.glow}`] } : {}}
                                    transition={{ duration: 0.8 }}
                                    style={{
                                        borderColor: isSelected || isHovered || isPulsing ? group.hex : undefined,
                                    }}
                                >
                                    <div className="spectrum-group-top">
                                        <span className="spectrum-group-name">
                                            <motion.span
                                                className={`spectrum-group-orb ${group.isWhite ? 'white-orb' : ''}`}
                                                animate={isHovered || isPulsing ? { scale: [1, 1.25, 1] } : { scale: 1 }}
                                                transition={{ duration: 0.6 }}
                                                style={{
                                                    backgroundColor: group.isWhite ? '#F8FAFC' : group.hex,
                                                    boxShadow: group.active || isHovered ? `0 0 12px ${group.glow}` : 'none',
                                                }}
                                            />
                                            {group.label}
                                        </span>
                                        <span className="spectrum-group-count">
                                            {group.count}/{GOAL_PER_COLOR} {group.ratio >= 1 ? '✓' : ''}
                                        </span>
                                    </div>

                                    <div className="spectrum-progress-track">
                                        <motion.div
                                            className="spectrum-progress-fill"
                                            initial={{ width: 0 }}
                                            animate={{ width: `${Math.round(group.ratio * 100)}%` }}
                                            transition={{ type: 'spring', stiffness: 100, damping: 18 }}
                                            style={{
                                                background: group.hex,
                                                boxShadow: group.active ? `0 0 10px ${group.glow}` : 'none',
                                            }}
                                        />
                                    </div>

                                    <div className="spectrum-group-fruits">
                                        {group.fruits.length > 0 ? group.fruits.slice(0, 2).join(', ') + (group.fruits.length > 2 ? ` +${group.fruits.length - 2}` : '') : 'No fruits yet'}
                                    </div>
                                </motion.button>
                            );
                        })}
                    </div>
                </div>

                <AnimatePresence mode="wait">
                    {selectedGroup ? (
                        <motion.div
                            key={selectedGroup.id}
                            className="definition-card"
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -6 }}
                            transition={{ duration: 0.22 }}
                            style={{ borderLeft: `4px solid ${selectedGroup.hex}` }}
                        >
                            <h4 style={{ margin: '0 0 0.4rem 0', color: selectedGroup.isWhite ? 'var(--color-text)' : selectedGroup.hex, textTransform: 'uppercase', fontSize: '0.8rem', letterSpacing: '1px' }}>
                                {selectedGroup.label} Phytonutrient Impact
                            </h4>
                            <p style={{ fontSize: '0.9rem', lineHeight: '1.5', fontStyle: 'italic', color: 'var(--color-text-muted)', margin: 0 }}>
                                "{COLOR_DEFINITIONS[selectedGroup.definitionKey] || COLOR_DEFINITIONS.blue}"
                            </p>
                        </motion.div>
                    ) : (
                        <motion.p
                            key="default-insight"
                            className="widget-insight"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            style={{ marginTop: '1rem' }}
                        >
                            {intelligence.activeGroupCount >= 4
                                ? "Excellent diversity! You're eating the rainbow."
                                : "Tap any color ring or group to explore its biological impact."}
                        </motion.p>
                    )}
                </AnimatePresence>
            </div>

            {/* Widget 2: Bio-Impact */}
            <div className="dash-widget bio-widget glass-panel">
                <div className="widget-header">
                    <h3>Bio-Impact</h3>
                    <span className="widget-subtitle">Active Benefits</span>
                </div>
                <div className="benefits-list">
                    {intelligence.topBenefits.length > 0 ? (
                        intelligence.topBenefits.map((benefit, i) => {
                            if (!benefit.label || !benefit.icon) return null; // Skip unknown
                            const Icon = benefit.icon;
                            return (
                                <div key={i} className="benefit-row">
                                    <div className="benefit-icon-box" style={{ background: `${benefit.color}20`, color: benefit.color }}>
                                        <Icon size={16} />
                                    </div>
                                    <span className="benefit-name">{benefit.label}</span>
                                    <div className="benefit-bar-container">
                                        <div
                                            className="benefit-bar"
                                            style={{
                                                width: `${Math.min(benefit.count * 10, 100)}%`, // Scale logic
                                                background: benefit.color
                                            }}
                                        />
                                    </div>
                                </div>
                            );
                        })
                    ) : (
                        <p className="empty-state-text">Add fruit to see health impacts.</p>
                    )}
                </div>
            </div>

            {/* Widget 3: Freshness Forecast (Actionable) */}
            <div className="dash-widget freshness-widget glass-panel" style={{ background: 'var(--color-surface-transparent)', borderColor: 'var(--glass-border)' }}>
                <div className="widget-header">
                    {/* Freshness Alerts */}
                    <h3>Freshness Forecast</h3>
                    <span className="widget-subtitle">Inventory Intel</span>
                </div>
                <div className="forecast-content">
                    {intelligence.expiringItems.length > 0 ? (
                        <div className="urgent-list">
                            {intelligence.expiringItems.slice(0, 2).map(fruit => (
                                <div key={fruit.id} className="urgent-item" style={{ background: 'rgba(125,125,125,0.1)', color: 'var(--color-text)' }}>
                                    <AlertTriangle size={16} color="#FF4D4D" />
                                    <div>
                                        <span className="urgent-name">{fruit.daysRemaining === 0 ? 'Expired' : `Eat ${fruit.name}`}</span>
                                        <span className="urgent-time">
                                            {fruit.daysRemaining === 0 ? 'Consumed?' : `${fruit.daysRemaining} day${fruit.daysRemaining === 1 ? '' : 's'} left`}
                                        </span>
                                    </div>
                                </div>
                            ))}
                            {intelligence.expiringItems.length > 2 && (
                                <div className="more-items">+{intelligence.expiringItems.length - 2} more expiring</div>
                            )}
                        </div>
                    ) : (
                        <div className="all-good-state">
                            <div className="check-ring">✓</div>
                            <p>Inventory is fresh.<br />No waste risk detected.</p>
                        </div>
                    )}
                </div>
            </div>



            {/* Widget 4: Live Global Pulse */}
            <div className="dash-widget pulse-widget glass-panel">
                <div className="widget-header">
                    <h3>Live Global Pulse</h3>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span className="widget-subtitle">Community Activity</span>
                        <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#10b981', boxShadow: '0 0 8px #10b981', animation: 'pulse 2s infinite' }}></div>
                    </div>
                </div>

                <div className="intelligence-display glass-panel" style={{ marginTop: '0', background: 'transparent', boxShadow: 'none', border: 'none' }}>
                    <div className="pulse-ticker-container" style={{ height: '160px', overflow: 'hidden', position: 'relative' }}>
                        <div className="pulse-ticker-content" style={{ display: 'flex', flexDirection: 'column', gap: '12px', animation: 'scrollUp 10s linear infinite' }}>
                            {feedEvents.length > 0 ? (
                                feedEvents.map((event) => (
                                    <div key={event.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
                                        <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.1 }}>
                                            <span style={{ fontWeight: 600, color: 'var(--color-primary)' }}>{event.userDisplayName || 'Anonymous'}</span>
                                            {event.location && <span style={{ fontSize: '0.65rem', opacity: 0.6 }}>from {event.location}</span>}
                                        </div>
                                        <span>
                                            {event.type === 'consumed' ? 'ate' : 'wasted'} {event.amount > 1 ? `${event.amount}x` : 'a'} {event.fruitName}
                                        </span>
                                        <span>{event.icon}</span>
                                        <span style={{ opacity: 0.5, fontSize: '0.75rem', marginLeft: 'auto' }}>
                                            {getRelativeTime(event.timestamp)}
                                        </span>
                                    </div>
                                ))
                            ) : (
                                <p style={{ color: 'var(--color-text-muted)', textAlign: 'center', padding: '1rem' }}>Listening for potential fruit events...</p>
                            )}
                        </div>
                    </div>
                </div>
            </div>

        </div >
    );
};

export default DashboardWidgets;
