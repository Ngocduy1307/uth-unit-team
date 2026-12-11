package vn.unit.affordability.statement.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.CreationTimestamp;

import java.time.OffsetDateTime;

@Entity
@Table(name = "statement_normalization_runs")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class StatementNormalizationRun {

    @Id
    @Column(name = "id", length = 36, nullable = false)
    private String id;

    @Column(name = "dossier_id", length = 36, nullable = false)
    private String dossierId;

    @Column(name = "source_system", length = 32, nullable = false)
    @Builder.Default
    private String sourceSystem = "DATA_AI";

    @Column(name = "total_transactions", nullable = false)
    @Builder.Default
    private Integer totalTransactions = 0;

    @Column(name = "duplicate_count", nullable = false)
    @Builder.Default
    private Integer duplicateCount = 0;

    @Column(name = "anomaly_count", nullable = false)
    @Builder.Default
    private Integer anomalyCount = 0;

    @Column(name = "months_covered", nullable = false)
    @Builder.Default
    private Integer monthsCovered = 0;

    @Column(name = "has_six_month_continuity", nullable = false)
    @Builder.Default
    private Boolean hasSixMonthContinuity = false;

    @Column(name = "continuity_notes", columnDefinition = "TEXT")
    private String continuityNotes;

    @Column(name = "executed_by", length = 64, nullable = false)
    private String executedBy;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;
}
