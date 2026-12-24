package vn.unit.affordability.financial.model;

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
import org.hibernate.annotations.UpdateTimestamp;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

@Entity
@Table(name = "policy_versions")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class PolicyVersion {

    @Id
    @Column(name = "id", length = 36, nullable = false)
    private String id;

    @Column(name = "version_code", length = 64, nullable = false, unique = true)
    private String versionCode;

    @Column(name = "description", columnDefinition = "TEXT")
    private String description;

    @Column(name = "max_dti_limit", precision = 5, scale = 4, nullable = false)
    @Builder.Default
    private BigDecimal maxDtiLimit = new BigDecimal("0.5000");

    @Column(name = "min_residual_limit", precision = 18, scale = 2, nullable = false)
    @Builder.Default
    private BigDecimal minResidualLimit = new BigDecimal("5000000.00");

    @Column(name = "stress1_income_factor", precision = 5, scale = 4, nullable = false)
    @Builder.Default
    private BigDecimal stress1IncomeFactor = new BigDecimal("0.8000");

    @Column(name = "stress2_income_factor", precision = 5, scale = 4, nullable = false)
    @Builder.Default
    private BigDecimal stress2IncomeFactor = new BigDecimal("0.8000");

    @Column(name = "stress2_expense_factor", precision = 5, scale = 4, nullable = false)
    @Builder.Default
    private BigDecimal stress2ExpenseFactor = new BigDecimal("1.1000");

    @Column(name = "is_active", nullable = false)
    @Builder.Default
    private Boolean isActive = true;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at", nullable = false)
    private OffsetDateTime updatedAt;
}
