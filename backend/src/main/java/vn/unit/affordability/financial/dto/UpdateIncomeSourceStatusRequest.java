package vn.unit.affordability.financial.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class UpdateIncomeSourceStatusRequest {

    @NotBlank
    @Pattern(regexp = "^(VERIFIED|EXCLUDED)$", message = "status must be VERIFIED or EXCLUDED")
    private String status;

    @Size(max = 500)
    private String note;

    @NotBlank(message = "reason is required")
    @Size(max = 500)
    private String reason;
}
