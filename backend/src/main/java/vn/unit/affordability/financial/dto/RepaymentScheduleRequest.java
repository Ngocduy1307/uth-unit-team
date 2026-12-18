package vn.unit.affordability.financial.dto;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class RepaymentScheduleRequest {

    @NotNull(message = "installmentNumber is required")
    @Min(value = 1, message = "installmentNumber must be >= 1")
    private Integer installmentNumber;

    @NotNull(message = "dueDate is required")
    private LocalDate dueDate;

    @DecimalMin(value = "0.00", message = "principalDue must be >= 0")
    private BigDecimal principalDue;

    @DecimalMin(value = "0.00", message = "interestDue must be >= 0")
    private BigDecimal interestDue;

    @NotNull(message = "totalDue is required")
    @DecimalMin(value = "0.01", message = "totalDue must be greater than 0")
    private BigDecimal totalDue;

    @Size(max = 24)
    private String status;

    private OffsetDateTime paidAt;

    private Long expectedDossierVersion;
}
