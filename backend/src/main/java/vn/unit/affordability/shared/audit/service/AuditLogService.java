package vn.unit.affordability.shared.audit.service;

import jakarta.persistence.criteria.Predicate;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.dossier.repository.DossierRepository;
import vn.unit.affordability.shared.audit.dto.AuditLogResponse;
import vn.unit.affordability.shared.audit.dto.PagedAuditLogResponse;
import vn.unit.affordability.shared.audit.model.AuditLog;
import vn.unit.affordability.shared.audit.repository.AuditLogRepository;
import vn.unit.affordability.shared.exception.BusinessValidationException;

import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

@Service
@RequiredArgsConstructor
public class AuditLogService {

    private static final int MAX_PAGE_SIZE = 100;

    private final AuditLogRepository auditLogRepository;
    private final DossierRepository dossierRepository;

    public PagedAuditLogResponse getAuditLogs(
            String dossierId,
            String action,
            String actorId,
            String fromDate,
            String toDate,
            int page,
            int size,
            String currentActorId,
            boolean isPrivileged) {
        if (page < 0) {
            throw new BusinessValidationException("page must be greater than or equal to 0");
        }
        int normalizedSize = size <= 0 ? 20 : Math.min(size, MAX_PAGE_SIZE);
        OffsetDateTime parsedFrom = parseDateBoundary(fromDate, false, "fromDate");
        OffsetDateTime parsedTo = parseDateBoundary(toDate, true, "toDate");
        if (parsedFrom != null && parsedTo != null && parsedFrom.isAfter(parsedTo)) {
            throw new BusinessValidationException("fromDate must not be after toDate");
        }

        List<String> makerDossierIds = isPrivileged || currentActorId == null || currentActorId.isBlank()
                ? List.of()
                : dossierRepository.findByMakerId(currentActorId).stream().map(Dossier::getId).toList();

        Specification<AuditLog> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (dossierId != null && !dossierId.isBlank()) {
                predicates.add(cb.equal(root.get("dossierId"), dossierId.trim()));
            }
            if (action != null && !action.isBlank()) {
                predicates.add(cb.equal(cb.upper(root.get("action")), action.trim().toUpperCase(Locale.ROOT)));
            }
            if (actorId != null && !actorId.isBlank()) {
                predicates.add(cb.equal(root.get("actorId"), actorId.trim()));
            }
            if (parsedFrom != null) {
                predicates.add(cb.greaterThanOrEqualTo(root.get("createdAt"), parsedFrom));
            }
            if (parsedTo != null) {
                predicates.add(cb.lessThanOrEqualTo(root.get("createdAt"), parsedTo));
            }
            if (!isPrivileged) {
                if (currentActorId == null || currentActorId.isBlank()) {
                    predicates.add(cb.disjunction());
                } else if (makerDossierIds.isEmpty()) {
                    predicates.add(cb.equal(root.get("actorId"), currentActorId));
                } else {
                    predicates.add(cb.or(
                            cb.equal(root.get("actorId"), currentActorId),
                            root.get("dossierId").in(makerDossierIds)
                    ));
                }
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };

        Pageable pageable = PageRequest.of(page, normalizedSize, Sort.by(Sort.Direction.DESC, "createdAt"));
        Page<AuditLog> result = auditLogRepository.findAll(spec, pageable);

        return PagedAuditLogResponse.builder()
                .content(result.getContent().stream().map(this::toResponse).toList())
                .page(result.getNumber())
                .size(result.getSize())
                .totalElements(result.getTotalElements())
                .totalPages(result.getTotalPages())
                .last(result.isLast())
                .build();
    }

    private OffsetDateTime parseDateBoundary(String raw, boolean endOfDay, String fieldName) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String trimmed = raw.trim();
        try {
            return OffsetDateTime.parse(trimmed);
        } catch (DateTimeParseException ignored) {
        }
        try {
            LocalDate date = LocalDate.parse(trimmed);
            return endOfDay
                    ? date.atTime(LocalTime.MAX).atOffset(ZoneOffset.UTC)
                    : date.atStartOfDay().atOffset(ZoneOffset.UTC);
        } catch (DateTimeParseException ex) {
            throw new BusinessValidationException("Invalid ISO date/datetime for " + fieldName + ": " + raw);
        }
    }

    private AuditLogResponse toResponse(AuditLog log) {
        return AuditLogResponse.builder()
                .id(log.getId())
                .dossierId(log.getDossierId())
                .entityName(log.getEntityName())
                .entityId(log.getEntityId())
                .action(log.getAction())
                .fieldName(log.getFieldName())
                .oldValue(log.getOldValue())
                .newValue(log.getNewValue())
                .actorId(log.getActorId())
                .actorRole(log.getActorRole())
                .reason(log.getReason())
                .createdAt(log.getCreatedAt())
                .build();
    }
}
