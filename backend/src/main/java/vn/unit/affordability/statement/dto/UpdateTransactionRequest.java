package vn.unit.affordability.statement.dto;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.math.BigDecimal;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class UpdateTransactionRequest {

    @Size(max = 32)
    private String normalizedCategory;

    private Boolean isAccepted;

    @Size(max = 255)
    private String exclusionReason;

    @DecimalMin(value = "0")
    private BigDecimal adjustedAmount;

    @Size(max = 1000)
    private String adjustmentReason;

    private Boolean isDuplicate;

    private Boolean isAnomaly;

    @Size(max = 255)
    private String anomalyReason;
}
