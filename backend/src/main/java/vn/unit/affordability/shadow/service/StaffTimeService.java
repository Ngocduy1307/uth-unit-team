package vn.unit.affordability.shadow.service;

import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.shadow.dto.StaffTimeSummaryResponse;
import vn.unit.affordability.shadow.model.StaffTimeLog;
import vn.unit.affordability.shadow.repository.StaffTimeLogRepository;
import vn.unit.affordability.shared.exception.ForbiddenOperationException;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class StaffTimeService {

    private final StaffTimeLogRepository staffTimeLogRepository;

    @Transactional
    public StaffTimeLog recordTransition(
            Dossier dossier,
            String actorId,
            String actorRole,
            String stage,
            OffsetDateTime startedAt,
            OffsetDateTime endedAt) {
        OffsetDateTime effectiveEnd = endedAt != null ? endedAt : OffsetDateTime.now();
        OffsetDateTime effectiveStart = startedAt != null ? startedAt : effectiveEnd;
        long durationMs = Math.max(0L, Duration.between(effectiveStart, effectiveEnd).toMillis());

        StaffTimeLog entry = StaffTimeLog.builder()
                .id(UUID.randomUUID().toString())
                .dossierId(dossier.getId())
                .bankCode(StringUtils.hasText(dossier.getBankCode()) ? dossier.getBankCode() : "MANUAL")
                .isShadow(Boolean.TRUE.equals(dossier.getIsShadow()))
                .actorId(StringUtils.hasText(actorId) ? actorId.trim() : "system")
                .actorRole(StringUtils.hasText(actorRole) ? actorRole.trim().toUpperCase() : "SYSTEM")
                .stage(stage)
                .startedAt(effectiveStart)
                .endedAt(effectiveEnd)
                .durationMs(durationMs)
                .build();
        return staffTimeLogRepository.save(entry);
    }

    public StaffTimeSummaryResponse getStaffTimeSummary(
            boolean shadow,
            String requestedBankId,
            String callerBankId,
            boolean isSuperAdmin) {
        String effectiveBankId = StringUtils.hasText(requestedBankId) ? requestedBankId.trim() : null;
        if (!isSuperAdmin && StringUtils.hasText(callerBankId)) {
            if (effectiveBankId != null && !effectiveBankId.equalsIgnoreCase(callerBankId.trim())) {
                throw new ForbiddenOperationException("Access denied for bankId: " + effectiveBankId);
            }
            effectiveBankId = callerBankId.trim();
        }

        List<StaffTimeLog> logs = effectiveBankId != null
                ? staffTimeLogRepository.findByIsShadowAndBankCodeOrderByCreatedAtDesc(shadow, effectiveBankId)
                : staffTimeLogRepository.findByIsShadowOrderByCreatedAtDesc(shadow);

        long totalDurationMs = logs.stream()
                .mapToLong(l -> l.getDurationMs() != null ? l.getDurationMs() : 0L)
                .sum();
        long uniqueDossiers = logs.stream()
                .map(StaffTimeLog::getDossierId)
                .distinct()
                .count();
        double overallAvg = logs.isEmpty() ? 0.0 : (double) totalDurationMs / logs.size();

        Map<String, List<StaffTimeLog>> grouped = new LinkedHashMap<>();
        for (StaffTimeLog item : logs) {
            String key = item.getStage() + "::" + item.getActorRole();
            grouped.computeIfAbsent(key, k -> new java.util.ArrayList<>()).add(item);
        }

        List<StaffTimeSummaryResponse.StageMetric> breakdown = grouped.values().stream()
                .map(group -> {
                    StaffTimeLog first = group.get(0);
                    long sum = group.stream()
                            .mapToLong(l -> l.getDurationMs() != null ? l.getDurationMs() : 0L)
                            .sum();
                    long uniq = group.stream().map(StaffTimeLog::getDossierId).distinct().count();
                    return StaffTimeSummaryResponse.StageMetric.builder()
                            .stage(first.getStage())
                            .actorRole(first.getActorRole())
                            .logCount(group.size())
                            .uniqueDossiers(uniq)
                            .totalDurationMs(sum)
                            .averageDurationMs((double) sum / group.size())
                            .build();
                })
                .sorted(Comparator.comparing(StaffTimeSummaryResponse.StageMetric::getStage)
                        .thenComparing(StaffTimeSummaryResponse.StageMetric::getActorRole))
                .toList();

        return StaffTimeSummaryResponse.builder()
                .shadow(shadow)
                .bankId(effectiveBankId)
                .totalDossiersProcessed(uniqueDossiers)
                .totalLogs(logs.size())
                .totalDurationMs(totalDurationMs)
                .overallAverageDurationMs(overallAvg)
                .breakdown(breakdown)
                .build();
    }
}
