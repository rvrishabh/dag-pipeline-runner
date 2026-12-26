import { ApiProperty } from '@nestjs/swagger';
import { EventType } from '../../events/event-types';

export class EventDto {
  @ApiProperty() id: string;
  @ApiProperty({ enum: Object.values(EventType) }) type: string;
  @ApiProperty({ type: String, nullable: true }) taskKey: string | null;
  @ApiProperty({ type: Number, nullable: true }) attempt: number | null;
  @ApiProperty() message: string;
  @ApiProperty() createdAt: Date;
}
